import type {
  ApiResponse,
  AuthResponse,
  DriverProfile,
  Ride,
  User,
  VehicleType,
  RideHistoryFilterParams,
  RideEventPayload,
  PaymentOrderResponse,
} from '../types';

const rawApiBaseUrl =
  import.meta.env.VITE_API_URL || import.meta.env.VITE_API_BASE_URL || '';

const API_BASE_URL =
  rawApiBaseUrl &&
  !rawApiBaseUrl.startsWith('http://') &&
  !rawApiBaseUrl.startsWith('https://') &&
  !rawApiBaseUrl.startsWith('/')
    ? `https://${rawApiBaseUrl}`
    : rawApiBaseUrl;

class ApiClient {
  private baseUrl: string;

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl.replace(/\/$/, '');
  }

  public getToken(): string | null {
    return localStorage.getItem('uberlite_token');
  }

  public setToken(token: string): void {
    localStorage.setItem('uberlite_token', token);
  }

  public removeToken(): void {
    localStorage.removeItem('uberlite_token');
    localStorage.removeItem('uberlite_user');
  }

  public getStoredUser(): { user: User; driver?: DriverProfile | null } | null {
    const raw = localStorage.getItem('uberlite_user');
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }

  public setStoredUser(user: User, driver?: DriverProfile | null): void {
    localStorage.setItem('uberlite_user', JSON.stringify({ user, driver }));
  }

  private async request<T>(
    endpoint: string,
    options: RequestInit = {},
  ): Promise<ApiResponse<T>> {
    const token = this.getToken();
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...((options.headers as Record<string, string>) || {}),
    };

    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    const url = `${this.baseUrl}${endpoint.startsWith('/') ? '' : '/'}${endpoint}`;

    const response = await fetch(url, {
      ...options,
      headers,
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      if (response.status === 401) {
        this.removeToken();
      }
      const errorMessage =
        data?.error?.message ||
        data?.message ||
        `Request failed with status ${response.status}`;
      const error = new Error(errorMessage) as any;
      error.statusCode = response.status;
      error.code = data?.error?.code;
      error.details = data?.error?.details;
      throw error;
    }

    return data;
  }

  public get<T>(endpoint: string, options?: RequestInit): Promise<ApiResponse<T>> {
    return this.request<T>(endpoint, { ...options, method: 'GET' });
  }

  public post<T>(endpoint: string, body?: any, options?: RequestInit): Promise<ApiResponse<T>> {
    return this.request<T>(endpoint, {
      ...options,
      method: 'POST',
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  }

  public patch<T>(endpoint: string, body?: any, options?: RequestInit): Promise<ApiResponse<T>> {
    return this.request<T>(endpoint, {
      ...options,
      method: 'PATCH',
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  }

  public put<T>(endpoint: string, body?: any, options?: RequestInit): Promise<ApiResponse<T>> {
    return this.request<T>(endpoint, {
      ...options,
      method: 'PUT',
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  }

  public delete<T>(endpoint: string, options?: RequestInit): Promise<ApiResponse<T>> {
    return this.request<T>(endpoint, { ...options, method: 'DELETE' });
  }

  // ─── Authentication API Endpoints ──────────────────────────────────────────
  public async login(email: string, password: string): Promise<ApiResponse<AuthResponse>> {
    const res = await this.post<AuthResponse>('/api/auth/login', { email, password });
    if (res.data?.token) {
      const driver = res.data.driver || (res.data.user as any)?.driverProfile || null;
      this.setToken(res.data.token);
      this.setStoredUser(res.data.user, driver);
    }
    return res;
  }

  public async register(payload: {
    email: string;
    password: string;
    name: string;
    phone?: string;
    role: 'PASSENGER' | 'DRIVER';
    licenseNumber?: string;
    vehicleType?: VehicleType;
    vehicleModel?: string;
    vehiclePlate?: string;
    vehicleColor?: string;
  }): Promise<ApiResponse<AuthResponse>> {
    const res = await this.post<AuthResponse>('/api/auth/register', payload);
    if (res.data?.token) {
      this.setToken(res.data.token);
      this.setStoredUser(res.data.user, res.data.driver);
    }
    return res;
  }

  // ─── Passenger API Endpoints ───────────────────────────────────────────────
  public async getPassengerProfile(): Promise<ApiResponse<User>> {
    return this.get<User>('/api/passenger/profile');
  }

  public async requestRide(payload: {
    pickupAddress: string;
    pickupLat: number;
    pickupLng: number;
    dropoffAddress: string;
    dropoffLat: number;
    dropoffLng: number;
    distanceKm?: number;
    durationMin?: number;
    vehicleType?: VehicleType;
  }): Promise<ApiResponse<Ride>> {
    return this.post<Ride>('/api/passenger/rides', payload);
  }

  public async getPassengerRides(status?: string): Promise<ApiResponse<Ride[]>> {
    const query = status ? `?status=${encodeURIComponent(status)}` : '';
    return this.get<Ride[]>(`/api/passenger/rides${query}`);
  }

  public async getPassengerActiveRide(): Promise<ApiResponse<{ ride: Ride | null }>> {
    return this.get<{ ride: Ride | null }>('/api/passenger/rides/active');
  }

  public async getPassengerRideHistory(filters?: RideHistoryFilterParams): Promise<ApiResponse<Ride[]>> {
    const query = this.buildFilterQuery(filters);
    return this.get<Ride[]>(`/api/passenger/rides/history${query}`);
  }

  public async getRideDetails(rideId: string): Promise<ApiResponse<Ride>> {
    return this.get<Ride>(`/api/passenger/rides/${rideId}`);
  }

  public async getNearbyDrivers(params: {
    pickupLat: number;
    pickupLng: number;
    maxRadiusKm?: number;
    vehicleType?: VehicleType;
    limit?: number;
  }): Promise<ApiResponse<{
    drivers: any[];
    count: number;
    summary?: {
      radiusKm: number;
      availableCount: number;
      estimatedPickupWaitMin: number;
      coarsePositions: Array<{ approxLat: number; approxLng: number; vehicleType: string }>;
    };
  }>> {
    return this.post('/api/passenger/drivers/nearby', params);
  }

  public async getRideTracking(rideId: string): Promise<ApiResponse<any>> {
    return this.get<any>(`/api/passenger/rides/${rideId}/track`);
  }

  public async matchRide(
    rideId: string,
    options?: { maxRadiusKm?: number; vehicleType?: VehicleType }
  ): Promise<ApiResponse<Ride>> {
    return this.post<Ride>(`/api/passenger/rides/${rideId}/match`, options || {});
  }

  public async assignRideDriver(rideId: string, driverId: string): Promise<ApiResponse<Ride>> {
    return this.post<Ride>(`/api/passenger/rides/${rideId}/assign`, { driverId });
  }

  public async updateRideVehicleType(rideId: string, vehicleType: VehicleType): Promise<ApiResponse<Ride>> {
    return this.patch<Ride>(`/api/passenger/rides/${rideId}/vehicle-type`, { vehicleType });
  }

  public async cancelRide(rideId: string): Promise<ApiResponse<Ride>> {
    return this.patch<Ride>(`/api/passenger/rides/${rideId}/cancel`);
  }

  public async estimateFare(payload: {
    pickupLat: number;
    pickupLng: number;
    dropoffLat: number;
    dropoffLng: number;
    vehicleType?: VehicleType;
  }): Promise<ApiResponse<any>> {
    return this.post<any>('/api/passenger/fare/estimate', payload);
  }

  public async submitRideFeedback(
    rideId: string,
    rating: number,
    comment?: string,
  ): Promise<ApiResponse<any>> {
    return this.post<any>(`/api/passenger/rides/${rideId}/feedback`, { rating, comment });
  }

  public async createPaymentOrder(rideId: string): Promise<ApiResponse<PaymentOrderResponse>> {
    return this.post<PaymentOrderResponse>(`/api/passenger/rides/${rideId}/payment/order`);
  }

  public async verifyRazorpayPayment(
    rideId: string,
    payload: {
      razorpay_order_id: string;
      razorpay_payment_id: string;
      razorpay_signature: string;
      paymentMethod?: 'UPI' | 'CARD' | 'NETBANKING' | 'WALLET';
    },
  ): Promise<ApiResponse<{ fare: any; alreadyPaid: boolean }>> {
    return this.post<{ fare: any; alreadyPaid: boolean }>(
      `/api/passenger/rides/${rideId}/payment/verify`,
      payload,
    );
  }

  public async recordPaymentFailure(
    rideId: string,
    payload: {
      razorpay_order_id?: string;
      razorpay_payment_id?: string;
      reason?: string;
    },
  ): Promise<ApiResponse<{ fare: any }>> {
    return this.post<{ fare: any }>(`/api/passenger/rides/${rideId}/payment/failure`, payload);
  }

  // ─── Driver API Endpoints ──────────────────────────────────────────────────
  public async getDriverProfile(): Promise<ApiResponse<DriverProfile & { user: User }>> {
    return this.get<DriverProfile & { user: User }>('/api/driver/profile');
  }

  public async getDriverAvailability(): Promise<ApiResponse<{ isAvailable: boolean }>> {
    return this.get<{ isAvailable: boolean }>('/api/driver/availability');
  }

  public async updateDriverAvailability(isAvailable: boolean): Promise<ApiResponse<DriverProfile>> {
    return this.patch<DriverProfile>('/api/driver/availability', { isAvailable });
  }

  public async updateDriverLocation(lat: number, lng: number): Promise<ApiResponse<DriverProfile>> {
    return this.patch<DriverProfile>('/api/driver/location', { lat, lng });
  }

  public async acceptRide(rideId: string): Promise<ApiResponse<Ride>> {
    return this.patch<Ride>(`/api/driver/rides/${rideId}/accept`);
  }

  public async rejectRide(rideId: string): Promise<ApiResponse<Ride>> {
    return this.patch<Ride>(`/api/driver/rides/${rideId}/reject`);
  }

  public async startRide(rideId: string): Promise<ApiResponse<Ride>> {
    return this.patch<Ride>(`/api/driver/rides/${rideId}/start`);
  }

  public async completeRide(
    rideId: string,
    distanceKm?: number,
    durationMin?: number,
  ): Promise<ApiResponse<Ride>> {
    return this.patch<Ride>(`/api/driver/rides/${rideId}/complete`, {
      distanceKm,
      durationMin,
    });
  }

  public async getDriverRides(status?: string): Promise<ApiResponse<Ride[]>> {
    const query = status ? `?status=${encodeURIComponent(status)}` : '';
    return this.get<Ride[]>(`/api/driver/rides${query}`);
  }

  public async getDriverActiveRide(): Promise<ApiResponse<{ ride: Ride | null }>> {
    return this.get<{ ride: Ride | null }>('/api/driver/rides/active');
  }

  public async getDriverRideHistory(filters?: RideHistoryFilterParams): Promise<ApiResponse<Ride[]>> {
    const query = this.buildFilterQuery(filters);
    return this.get<Ride[]>(`/api/driver/rides/history${query}`);
  }

  public async getDriverFeedbacks(): Promise<ApiResponse<any[]>> {
    return this.get<any[]>('/api/driver/feedbacks');
  }

  // ─── Ride History Filter Query Builder (Task #41) ─────────────────────────
  private buildFilterQuery(filters?: RideHistoryFilterParams): string {
    if (!filters) return '';
    const params = new URLSearchParams();
    if (filters.search) params.set('search', filters.search);
    if (filters.status) params.set('status', filters.status);
    if (filters.startDate) params.set('startDate', filters.startDate);
    if (filters.endDate) params.set('endDate', filters.endDate);
    if (filters.from) params.set('from', filters.from);
    if (filters.to) params.set('to', filters.to);
    if (filters.minFare !== undefined) params.set('minFare', String(filters.minFare));
    if (filters.maxFare !== undefined) params.set('maxFare', String(filters.maxFare));
    if (filters.vehicleType) params.set('vehicleType', filters.vehicleType);
    if (filters.rating !== undefined) params.set('rating', String(filters.rating));
    if (filters.sortBy) params.set('sortBy', filters.sortBy);
    if (filters.sortOrder) params.set('sortOrder', filters.sortOrder);
    if (filters.limit !== undefined) params.set('limit', String(filters.limit));
    if (filters.offset !== undefined) params.set('offset', String(filters.offset));
    const qs = params.toString();
    return qs ? `?${qs}` : '';
  }

  // ─── Real-time SSE Subscriptions (Task #42) ──────────────────────────────
  public subscribeToPassengerRideEvents(
    rideId?: string,
    onEvent?: (payload: RideEventPayload) => void,
    onError?: (err: Event) => void,
  ): EventSource | null {
    return this.createSseConnection(
      rideId ? `/api/passenger/rides/${rideId}/events` : '/api/passenger/rides/events',
      onEvent,
      onError,
    );
  }

  public subscribeToDriverRideEvents(
    onEvent?: (payload: RideEventPayload) => void,
    onError?: (err: Event) => void,
  ): EventSource | null {
    return this.createSseConnection('/api/driver/rides/events', onEvent, onError);
  }

  private createSseConnection(
    endpoint: string,
    onEvent?: (payload: RideEventPayload) => void,
    onError?: (err: Event) => void,
  ): EventSource | null {
    if (typeof EventSource === 'undefined') return null;
    const token = this.getToken();
    const sep = endpoint.includes('?') ? '&' : '?';
    const url = `${this.baseUrl}${endpoint}${token ? `${sep}token=${encodeURIComponent(token)}` : ''}`;
    const es = new EventSource(url);

    if (onEvent) {
      es.addEventListener('ride_update', (e: MessageEvent) => {
        try {
          const payload: RideEventPayload = JSON.parse(e.data);
          onEvent(payload);
        } catch { /* ignore parse errors */ }
      });
    }

    if (onError) {
      es.onerror = onError;
    }

    return es;
  }
}

export const apiClient = new ApiClient(API_BASE_URL);
