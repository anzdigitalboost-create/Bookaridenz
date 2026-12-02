// Copy for the fixed-price day tours. Prices, passenger limits and overtime
// rates are served by GET /api/day-tours (api/_lib/day-tours.js), which every
// BookARide site shares; the page replaces the fallback numbers below with
// those once loaded, and the server price is the one charged.
// Prices are NZD and include GST. The card fee (2.9% + $0.30) is added at checkout.

export const DAY_TOUR_VEHICLES = [
  { id: 'five-seat', label: 'Sedan', maxPassengers: 3, overtimePerHour: 80 },
  { id: 'seven-seat', label: 'People mover', maxPassengers: 5, overtimePerHour: 100 },
  { id: 'twelve-seat', label: 'Mercedes 12-seater', maxPassengers: 11, overtimePerHour: 150 },
];

export const DAY_TOURS = [
  {
    id: 'hobbiton',
    name: 'Hobbiton Day Tour',
    summary: 'Private return transfer from your door in Auckland to the Hobbiton Movie Set, with your driver waiting while you do the tour.',
    stops: ['Hobbiton Movie Set, Matamata'],
    prices: { 'five-seat': 650, 'seven-seat': 900, 'twelve-seat': 1300 },
  },
  {
    id: 'hobbiton-waitomo',
    name: 'Hobbiton + Waitomo Glowworm Caves',
    summary: 'Two highlights in one day: the Hobbiton Movie Set, then the Waitomo Glowworm Caves, and home to Auckland in the evening.',
    stops: ['Hobbiton Movie Set, Matamata', 'Waitomo Glowworm Caves'],
    prices: { 'five-seat': 750, 'seven-seat': 1000, 'twelve-seat': 1600 },
  },
];

export const DAY_TOUR_INCLUDES = [
  'Private vehicle and driver for up to 10 hours',
  'Door-to-door pickup and drop-off anywhere in Auckland, same price',
  'Driver waits while you do your tour',
  'GST included',
];

export const DAY_TOUR_EXCLUDES = [
  'Hobbiton Movie Set tour tickets (paid by you, book with Hobbiton Tours)',
  'Waitomo Glowworm Caves tickets (paid by you, book with Waitomo)',
  'Meals and personal expenses',
  'Time beyond 10 hours, charged afterwards at the hourly overtime rate',
];

export function cardFee(price) {
  return Math.round((price * 0.029 + 0.3) * 100) / 100;
}

export function formatNzd(amount) {
  return `$${Number(amount).toLocaleString('en-NZ', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}
