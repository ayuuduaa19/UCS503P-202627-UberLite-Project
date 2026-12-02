export interface PresetRoute {
  name: string;
  pickupAddress: string;
  pickupLat: number;
  pickupLng: number;
  dropoffAddress: string;
  dropoffLat: number;
  dropoffLng: number;
}

export const PRESET_ROUTES: PresetRoute[] = [
  {
    name: 'Connaught Place ➔ Cyber City Gurugram',
    pickupAddress: 'Connaught Place, New Delhi',
    pickupLat: 28.6315,
    pickupLng: 77.2167,
    dropoffAddress: 'DLF Cyber City, Gurugram',
    dropoffLat: 28.4952,
    dropoffLng: 77.0895,
  },
  {
    name: 'IGI Airport T3 ➔ Noida Sector 18',
    pickupAddress: 'Indira Gandhi International Airport, Terminal 3',
    pickupLat: 28.5562,
    pickupLng: 77.1000,
    dropoffAddress: 'Sector 18 Market, Noida',
    dropoffLat: 28.5708,
    dropoffLng: 77.3260,
  },
  {
    name: 'Saket Select Citywalk ➔ India Gate',
    pickupAddress: 'Select Citywalk Mall, Saket',
    pickupLat: 28.5284,
    pickupLng: 77.2185,
    dropoffAddress: 'India Gate, Rajpath, New Delhi',
    dropoffLat: 28.6129,
    dropoffLng: 77.2295,
  },
];
