import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import axios from 'axios';
import { toast } from 'sonner';
import {
  Home, ChevronRight, MapPin, Clock, Users, CheckCircle, XCircle, Car, ShieldCheck, Lock,
} from 'lucide-react';
import { Button } from '../components/ui/button';
import { Card, CardContent } from '../components/ui/card';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Textarea } from '../components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import SEO from '../components/SEO';
import LoadingSpinner from '../components/LoadingSpinner';
import GoogleAddressInput from '../components/GoogleAddressInput';
import { CustomDatePicker, CustomTimePicker } from '../components/DateTimePicker';
import { API } from '../config/api';
import { trackEvent, getAttribution } from '../lib/analytics';
import siteConfig from '../config/siteConfig';
import {
  DAY_TOURS, DAY_TOUR_VEHICLES, DAY_TOUR_INCLUDES, DAY_TOUR_EXCLUDES, cardFee, formatNzd,
} from '../data/dayTours';

const HOBBITON_ADDRESS = 'Hobbiton Movie Set, 501 Buckland Road, Hinuera, Matamata, New Zealand';
const HERO_IMAGE = 'https://images.unsplash.com/photo-1584956861988-913b8c1c7270?auto=compress&cs=tinysrgb&w=1920&q=80';

const FAQS = [
  {
    q: 'Is the price the same from anywhere in Auckland?',
    a: 'Yes. The package price is the same whether we pick you up in the CBD or anywhere else in Auckland, and it covers the return trip.',
  },
  {
    q: 'Are Hobbiton and Waitomo tickets included?',
    a: 'No. Tickets are paid by you. Book your Hobbiton Movie Set tour and Waitomo Glowworm Caves tickets directly with them, then choose a pickup time that gets you there before your tour starts.',
  },
  {
    q: 'How long is the day, and what if we run over?',
    a: 'The package includes up to 10 hours with your vehicle and driver, which suits a Hobbiton tour (and Waitomo on the two-stop package) with time to spare. If the day runs past 10 hours, extra time is charged afterwards per hour: Sedan $80, People mover $100, Mercedes 12-seater $150 (GST incl.).',
  },
  {
    q: 'Is GST included?',
    a: 'Yes. Prices include GST. A card processing fee of 2.9% + $0.30 is added at checkout.',
  },
];

function toDateString(date) {
  if (!date) return '';
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function toTimeString(date) {
  if (!date) return '';
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

export const HobbitonDayTours = () => {
  const [packageId, setPackageId] = useState('hobbiton');
  const [vehicleType, setVehicleType] = useState('five-seat');
  const [passengers, setPassengers] = useState('2');
  const [pickupAddress, setPickupAddress] = useState('');
  const [pickupDate, setPickupDate] = useState(null);
  const [pickupTime, setPickupTime] = useState(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [notes, setNotes] = useState('');
  const [quote, setQuote] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const formRef = useRef(null);
  const [catalog, setCatalog] = useState(null);

  // Prices, passenger limits and overtime rates come from the shared engine
  // (GET /api/day-tours) so every BookARide site shows the same numbers.
  useEffect(() => {
    axios.get(`${API}/day-tours`, { timeout: 15000 })
      .then((res) => setCatalog(res.data))
      .catch(() => setCatalog(null));
  }, []);

  const vehicles = useMemo(() => DAY_TOUR_VEHICLES.map((v) => {
    const live = catalog?.vehicles?.find((c) => c.id === v.id);
    const merged = live ? { ...v, maxPassengers: live.maxPassengers, overtimePerHour: live.overtimePerHour } : v;
    return { ...merged, seats: `Up to ${merged.maxPassengers} passengers` };
  }), [catalog]);
  const tours = useMemo(() => DAY_TOURS.map((t) => {
    const live = catalog?.tours?.find((c) => c.id === t.id);
    return live ? { ...t, prices: { ...t.prices, ...live.prices } } : t;
  }), [catalog]);

  const tour = tours.find((t) => t.id === packageId) || tours[0];
  const vehicle = vehicles.find((v) => v.id === vehicleType) || vehicles[0];
  const price = tour.prices[vehicle.id];
  const fee = cardFee(price);
  const paxOptions = useMemo(
    () => Array.from({ length: vehicle.maxPassengers }, (_, i) => String(i + 1)),
    [vehicle.maxPassengers]
  );

  useEffect(() => {
    if (parseInt(passengers, 10) > vehicle.maxPassengers) setPassengers(String(vehicle.maxPassengers));
  }, [vehicle.maxPassengers, passengers]);

  // The charged price always comes from the server; fetch it for the summary.
  useEffect(() => {
    let cancelled = false;
    setQuote(null);
    axios.post(`${API}/calculate-price`, {
      serviceType: 'day-tour',
      packageId,
      vehicleType,
      passengers: parseInt(passengers, 10) || 1,
      pickupAddress: pickupAddress || 'Auckland, New Zealand',
      dropoffAddress: HOBBITON_ADDRESS,
    }, { timeout: 15000 })
      .then((res) => { if (!cancelled) setQuote(res.data); })
      .catch(() => { if (!cancelled) setQuote(null); });
    return () => { cancelled = true; };
  }, [packageId, vehicleType, passengers, pickupAddress]);

  const choose = (nextPackage, nextVehicle) => {
    setPackageId(nextPackage);
    if (nextVehicle) setVehicleType(nextVehicle);
    trackEvent('day_tour_selected');
    window.setTimeout(() => formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 0);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;
    if (!pickupAddress) { toast.error('Please enter your pickup address in Auckland'); return; }
    if (!pickupDate || !pickupTime) { toast.error('Please choose your tour date and pickup time'); return; }
    if (!name || !email || !phone) { toast.error('Please fill in your contact details'); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { toast.error('Please enter a valid email address'); return; }
    if (!quote?.totalPrice) { toast.error('Please wait for the price to load'); return; }

    setSubmitting(true);
    try {
      trackEvent('booking_submitted');
      const { data: booking } = await axios.post(`${API}/bookings`, {
        serviceType: 'day-tour',
        packageId,
        vehicleType,
        passengers: String(parseInt(passengers, 10) || 1),
        pickupAddress,
        dropoffAddress: HOBBITON_ADDRESS,
        date: toDateString(pickupDate),
        time: toTimeString(pickupTime),
        name,
        email,
        phone,
        notes,
        pricing: quote,
        status: 'pending',
        attribution: getAttribution(),
      }, { timeout: 15000 });

      try {
        const { data } = await axios.post(`${API}/payment/create-checkout`, {
          booking_id: booking.id,
          origin_url: window.location.origin,
        }, { timeout: 15000 });
        if (data?.url) {
          window.location.href = data.url;
          return;
        }
      } catch (paymentError) {
        // Fall through to the confirmation toast below.
      }
      setSubmitting(false);
      toast.success(`Booking #${booking.referenceNumber || booking.id?.slice(0, 8)} received. We'll email you a payment link shortly.`);
    } catch (error) {
      setSubmitting(false);
      const detail = error.response?.data?.detail;
      toast.error(typeof detail === 'string' && detail.trim() ? detail : 'Booking failed. Please try again or contact us.');
    }
  };

  const siteUrl = siteConfig.siteUrl || 'https://www.bookaride.co.nz';
  const schema = {
    '@context': 'https://schema.org',
    '@type': 'TouristTrip',
    name: 'Private Hobbiton Day Tours from Auckland',
    description: 'Private full-day Hobbiton and Waitomo Glowworm Caves tours from anywhere in Auckland, priced per vehicle.',
    touristType: ['Families', 'Groups', 'Film fans'],
    provider: { '@type': 'LocalBusiness', name: siteConfig.siteName || 'Book A Ride NZ', url: siteUrl },
    offers: tours.flatMap((t) => vehicles.map((v) => ({
      '@type': 'Offer',
      name: `${t.name} — ${v.label}`,
      price: String(t.prices[v.id]),
      priceCurrency: 'NZD',
      availability: 'https://schema.org/InStock',
      url: `${siteUrl}/hobbiton-tours`,
    }))),
  };
  const faqSchema = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: FAQS.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })),
  };

  return (
    <div className="min-h-screen bg-white">
      {submitting && <LoadingSpinner message="Processing your booking..." />}
      <SEO
        title="Private Hobbiton Day Tours from Auckland"
        description="Private Hobbiton day tours from anywhere in Auckland from $650 per vehicle, GST included. Add the Waitomo Glowworm Caves. Book and pay online."
        keywords="Hobbiton day tour from Auckland, private Hobbiton tour, Hobbiton and Waitomo day trip, Auckland to Hobbiton private transfer"
        canonical="/hobbiton-tours"
        ogImage={HERO_IMAGE}
      />
      <Helmet>
        <script type="application/ld+json">{JSON.stringify(schema)}</script>
        <script type="application/ld+json">{JSON.stringify(faqSchema)}</script>
      </Helmet>

      <section className="relative text-white pt-20 pb-16 overflow-hidden">
        <div className="absolute inset-0">
          <img src={HERO_IMAGE} alt="Hobbiton Movie Set hobbit hole with a round green door" className="w-full h-full object-cover" fetchPriority="high" loading="eager" />
          <div className="absolute inset-0 bg-gradient-to-r from-black/85 via-black/65 to-black/40" />
        </div>
        <nav className="relative z-10 mb-8" aria-label="Breadcrumb">
          <div className="container mx-auto px-4">
            <ol className="flex items-center gap-2 text-sm">
              <li><Link to="/" className="text-white/70 hover:text-gold flex items-center gap-1"><Home className="w-4 h-4" /><span className="hidden sm:inline">Home</span></Link></li>
              <li className="text-white/50"><ChevronRight className="w-4 h-4" /></li>
              <li><span className="text-gold font-medium">Hobbiton Day Tours</span></li>
            </ol>
          </div>
        </nav>
        <div className="container mx-auto px-4 relative z-10">
          <div className="max-w-3xl">
            <span className="inline-block bg-gold/20 text-gold border border-gold/40 text-sm font-semibold px-4 py-1.5 rounded-full mb-5">FIXED PRICE · GST INCLUDED</span>
            <h1 className="text-4xl sm:text-5xl font-bold mb-5">
              Private Hobbiton Day Tours
              <span className="block text-gold mt-2">from anywhere in Auckland</span>
            </h1>
            <p className="text-lg text-gray-200 mb-8 max-w-2xl">
              One vehicle and driver for up to 10 hours, door to door. One price per vehicle, not per person, from {formatNzd(650)}.
            </p>
            <div className="flex flex-wrap gap-6 text-sm text-gray-200">
              <span className="flex items-center gap-2"><Clock className="w-4 h-4 text-gold" />Up to 10 hours</span>
              <span className="flex items-center gap-2"><MapPin className="w-4 h-4 text-gold" />Pickup anywhere in Auckland</span>
              <span className="flex items-center gap-2"><Users className="w-4 h-4 text-gold" />1 to 11 passengers</span>
            </div>
          </div>
        </div>
      </section>

      <section className="py-14 bg-gray-50">
        <div className="container mx-auto px-4">
          <h2 className="text-3xl font-bold text-gray-900 mb-2">Choose your tour</h2>
          <p className="text-gray-600 mb-8">Prices are per vehicle and include GST. A card fee of 2.9% + $0.30 is added at checkout.</p>
          <div className="grid gap-6 lg:grid-cols-2">
            {tours.map((t) => (
              <Card key={t.id} className={`border-2 ${packageId === t.id ? 'border-gold' : 'border-transparent'}`}>
                <CardContent className="p-6">
                  <h3 className="text-2xl font-bold text-gray-900 mb-2">{t.name}</h3>
                  <p className="text-gray-600 mb-4">{t.summary}</p>
                  <ul className="mb-5 space-y-1 text-sm text-gray-700">
                    {t.stops.map((s) => <li key={s} className="flex items-center gap-2"><MapPin className="w-4 h-4 text-gold" />{s}</li>)}
                  </ul>
                  <div className="grid gap-3 sm:grid-cols-3">
                    {vehicles.map((v) => (
                      <button
                        type="button"
                        key={v.id}
                        onClick={() => choose(t.id, v.id)}
                        className={`rounded-lg border p-3 text-left transition-colors min-h-[44px] ${packageId === t.id && vehicleType === v.id ? 'border-gold bg-gold/10' : 'border-gray-200 hover:border-gold'}`}
                      >
                        <span className="flex items-center gap-1 text-sm font-semibold text-gray-900"><Car className="w-4 h-4" />{v.label}</span>
                        <span className="block text-xs text-gray-500">{v.seats}</span>
                        <span className="block text-xl font-bold text-gray-900 mt-1">{formatNzd(t.prices[v.id])}</span>
                      </button>
                    ))}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>

          <div className="grid gap-6 md:grid-cols-2 mt-10">
            <div>
              <h3 className="font-semibold text-gray-900 mb-3">Included</h3>
              <ul className="space-y-2 text-gray-700">
                {DAY_TOUR_INCLUDES.map((i) => <li key={i} className="flex gap-2"><CheckCircle className="w-5 h-5 text-green-600 shrink-0" />{i}</li>)}
              </ul>
            </div>
            <div>
              <h3 className="font-semibold text-gray-900 mb-3">Not included</h3>
              <ul className="space-y-2 text-gray-700">
                {DAY_TOUR_EXCLUDES.map((i) => <li key={i} className="flex gap-2"><XCircle className="w-5 h-5 text-gray-400 shrink-0" />{i}</li>)}
              </ul>
            </div>
          </div>

          <div className="mt-10">
            <h3 className="font-semibold text-gray-900 mb-1">Overtime beyond 10 hours</h3>
            <p className="text-gray-600 mb-3 text-sm">Charged afterwards per extra hour, GST included.</p>
            <div className="grid gap-3 sm:grid-cols-3">
              {vehicles.map((v) => (
                <div key={v.id} className="rounded-lg border border-gray-200 bg-white p-3 flex justify-between">
                  <span className="text-gray-700">{v.label}</span>
                  <span className="font-semibold text-gray-900">{formatNzd(v.overtimePerHour)}/hour</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section ref={formRef} className="py-14" id="book">
        <div className="container mx-auto px-4">
          <div className="grid gap-8 lg:grid-cols-3">
            <form onSubmit={handleSubmit} className="lg:col-span-2 space-y-6">
              <h2 className="text-3xl font-bold text-gray-900">Book your day tour</h2>
              <div className="grid gap-4 sm:grid-cols-3">
                <div>
                  <Label htmlFor="dt-package">Tour</Label>
                  <Select value={packageId} onValueChange={setPackageId}>
                    <SelectTrigger id="dt-package"><SelectValue /></SelectTrigger>
                    <SelectContent>{tours.map((t) => <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <div>
                  <Label htmlFor="dt-vehicle">Vehicle</Label>
                  <Select value={vehicleType} onValueChange={setVehicleType}>
                    <SelectTrigger id="dt-vehicle"><SelectValue /></SelectTrigger>
                    <SelectContent>{vehicles.map((v) => <SelectItem key={v.id} value={v.id}>{v.label} ({v.seats.toLowerCase()})</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <div>
                  <Label htmlFor="dt-pax">Passengers</Label>
                  <Select value={passengers} onValueChange={setPassengers}>
                    <SelectTrigger id="dt-pax"><SelectValue /></SelectTrigger>
                    <SelectContent>{paxOptions.map((n) => <SelectItem key={n} value={n}>{n}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
              </div>
              <div>
                <Label htmlFor="dt-pickup">Pickup address in Auckland</Label>
                <GoogleAddressInput
                  id="dt-pickup"
                  value={pickupAddress}
                  onChange={setPickupAddress}
                  onSelect={setPickupAddress}
                  placeholder="Start typing your address..."
                  required
                />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <Label>Tour date</Label>
                  <CustomDatePicker selected={pickupDate} onChange={setPickupDate} minDate={new Date()} placeholder="Select date" />
                </div>
                <div>
                  <Label>Pickup time</Label>
                  <CustomTimePicker selected={pickupTime} onChange={setPickupTime} placeholder="Select time" />
                  <p className="text-xs text-gray-500 mt-1">Allow about 2.5 hours to reach Hobbiton before your tour time.</p>
                </div>
              </div>
              <div className="grid gap-4 sm:grid-cols-3">
                <div><Label htmlFor="dt-name">Full name</Label><Input id="dt-name" value={name} onChange={(e) => setName(e.target.value)} required /></div>
                <div><Label htmlFor="dt-email">Email</Label><Input id="dt-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></div>
                <div><Label htmlFor="dt-phone">Phone</Label><Input id="dt-phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} required /></div>
              </div>
              <div>
                <Label htmlFor="dt-notes">Notes (tour times, child seats, anything we should know)</Label>
                <Textarea id="dt-notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} />
              </div>
            </form>

            <Card className="h-fit lg:sticky lg:top-24">
              <CardContent className="p-6 space-y-3">
                <h3 className="text-lg font-bold text-gray-900">{tour.name}</h3>
                <p className="text-sm text-gray-600">{vehicle.label} · {passengers} passenger{passengers === '1' ? '' : 's'}</p>
                <div className="flex justify-between text-gray-700"><span>Tour price (GST incl.)</span><span>{formatNzd(price)}</span></div>
                <div className="flex justify-between text-gray-700"><span>Card processing fee</span><span>{formatNzd(quote?.stripeFee ?? fee)}</span></div>
                <div className="flex justify-between text-xl font-bold text-gray-900 border-t pt-3"><span>Total</span><span>{formatNzd(quote?.totalPrice ?? (price + fee))}</span></div>
                <Button onClick={handleSubmit} disabled={submitting || !quote} className="w-full bg-gold hover:bg-gold/90 text-black font-semibold py-6 text-lg">
                  <Lock className="w-4 h-4 mr-2" />Book and pay securely
                </Button>
                <p className="flex items-center gap-2 text-xs text-gray-500"><ShieldCheck className="w-4 h-4" />Secure payment by Stripe. Online bookings need at least 12 hours notice.</p>
                <p className="text-xs text-gray-500">Includes up to 10 hours. Extra time: {formatNzd(vehicle.overtimePerHour)}/hour, charged afterwards. Tickets not included.</p>
              </CardContent>
            </Card>
          </div>
        </div>
      </section>

      <section className="py-14 bg-gray-50">
        <div className="container mx-auto px-4 max-w-3xl">
          <h2 className="text-3xl font-bold text-gray-900 mb-6">Questions</h2>
          <div className="space-y-5">
            {FAQS.map((f) => (
              <div key={f.q}>
                <h3 className="font-semibold text-gray-900">{f.q}</h3>
                <p className="text-gray-700 mt-1">{f.a}</p>
              </div>
            ))}
          </div>
          <p className="mt-8 text-gray-700">
            Only need a one-way or return transfer to Hobbiton? <Link to="/book-now" className="text-gold underline">Get an instant quote</Link>.
          </p>
        </div>
      </section>
    </div>
  );
};

export default HobbitonDayTours;
