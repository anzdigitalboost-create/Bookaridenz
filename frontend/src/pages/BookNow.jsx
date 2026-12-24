import React, { useState, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { MapPin, Calendar, Users, DollarSign, Clock, Mail, Phone, User, Wrench, Plane, CheckCircle, Luggage, ShieldCheck, Lock } from 'lucide-react';
import siteConfig from '../config/siteConfig';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import { Textarea } from '../components/ui/textarea';
import { Card, CardContent } from '../components/ui/card';
import { toast } from 'sonner';
import axios from 'axios';
import SEO from '../components/SEO';
import LoadingSpinner from '../components/LoadingSpinner';
import { CustomDatePicker, CustomTimePicker } from '../components/DateTimePicker';
import GoogleAddressInput from '../components/GoogleAddressInput';
import { API } from '../config/api';
import { trackEvent, getAttribution } from '../lib/analytics';

const DROPOFF_QUICK_ADDRESSES = [
  { label: 'Auckland Airport', address: 'Auckland Airport, Ray Emery Drive, Mangere, Auckland 2022, New Zealand' },
  { label: 'Auckland Domestic', address: 'Auckland Airport, Ray Emery Drive, Mangere, Auckland 2022, New Zealand' },
];
const HOBBITON_DESTINATION = /hobbiton|matamata|waitomo|hinuera/i;
// Airport trips need a flight number. Keep in step with api/_lib/flight.js.
// "Airport Oaks" is a residential suburb next to AKL, not the airport.
const AIRPORT_ADDRESS = /\bairport\b(?!\s+oaks)/i;
// Auckland-based: Auckland Airport is the only airport served. Keep in step with api/_lib/flight.js.
const AUCKLAND_AIRPORT = /auckland\s+(international\s+)?airport|ray emery|\bakl\b|george bolt|tom pearce|m[aā]ngere/i;
const isOtherAirport = (address) => AIRPORT_ADDRESS.test(address || '') && !AUCKLAND_AIRPORT.test(address || '');
const isValidFlightNumber = (value) =>
  /^(?=.*[A-Za-z])[A-Za-z0-9]{2,3}\d{1,4}[A-Za-z]?$/.test(String(value || '').replace(/[\s-]/g, ''));
// Holiday-season rule (Dec 2026): every online booking needs a full day's
// notice so a driver and vehicle can be arranged. Keep in sync with
// MIN_BOOKING_NOTICE_HOURS in api/bookings.js.
const MIN_BOOKING_NOTICE_HOURS = 24;
// A five-seater carries at most 3 luggage units: checked bag = 1, cabin bag =
// 0.5, backpack/small bag = 0 (goes at the passenger's feet). Keep in sync
// with resolveVehicleType in api/_lib/pricing.js.
const FIVE_SEAT_MAX_LUGGAGE_UNITS = 3;
// A seven-seater: passengers + luggage units up to 11 (5 pax up to 6, 4 pax
// up to 7); more goes to the twelve-seater. Keep in sync with
// resolveVehicleType in api/_lib/pricing.js.
const sevenSeatMaxLuggageUnits = (passengers) => 11 - passengers;
const luggageUnitsOf = (checked, cabin) => (parseInt(checked, 10) || 0) + 0.5 * (parseInt(cabin, 10) || 0);

function getNZOffset(dateStr) {
  try {
    const dt = new Date(dateStr + 'T12:00:00Z');
    const parts = new Intl.DateTimeFormat('en', {
      timeZone: 'Pacific/Auckland',
      timeZoneName: 'longOffset',
    }).formatToParts(dt);
    return parts.find(part => part.type === 'timeZoneName')?.value?.replace('GMT', '') || '+12:00';
  } catch {
    return '+12:00';
  }
}

function hoursUntilPickup(dateStr, timeStr) {
  if (!dateStr || !timeStr) return null;
  const pickup = new Date(dateStr + 'T' + timeStr + ':00' + getNZOffset(dateStr));
  if (Number.isNaN(pickup.getTime())) return null;
  return (pickup.getTime() - Date.now()) / (1000 * 60 * 60);
}

export const BookNow = () => {
  const { i18n } = useTranslation();

  const [formData, setFormData] = useState({
    serviceType: 'airport-transfer',
    pickupAddress: '',
    dropoffAddress: '',
    date: '',
    time: '',
    passengers: '1',
    vehicleType: 'five-seat',
    vipAirportPickup: false,
    oversizedLuggage: false,
    // Luggage starts empty so the customer has to answer (0 is a valid answer).
    cabinBags: '',
    checkedBags: '',
    smallBags: '',
    oversizedLuggageCount: 0,
    childSeats: 0,
    boosterSeats: 0,
    // Single flight number and time for outbound
    flightNumber: '',
    flightTime: '',
    // Return trip - simplified to just date, time, and one flight number
    returnDate: '',
    returnTime: '',
    returnFlightNumber: '',
    name: '',
    email: '',
    phone: '',
    notes: '',
    paymentMethod: 'card',
    notificationPreference: 'both',
    acceptedTerms: false
  });

  // Returning customer
  const [isReturningCustomer, setIsReturningCustomer] = useState(false);

  useEffect(() => {
    const savedCustomer = localStorage.getItem('bookaride_customer');
    if (savedCustomer) {
      try {
        const customer = JSON.parse(savedCustomer);
        setFormData(prev => ({
          ...prev,
          name: customer.name || '',
          email: customer.email || '',
          phone: customer.phone || ''
        }));
        setIsReturningCustomer(true);
      } catch (e) {
        console.error('Error loading saved customer:', e);
      }
    }
  }, []);

  const saveCustomerDetails = () => {
    if (formData.name && formData.email) {
      localStorage.setItem('bookaride_customer', JSON.stringify({
        name: formData.name,
        email: formData.email,
        phone: formData.phone,
        lastBooking: new Date().toISOString()
      }));
    }
  };

  const clearSavedCustomer = () => {
    localStorage.removeItem('bookaride_customer');
    setFormData(prev => ({ ...prev, name: '', email: '', phone: '' }));
    setIsReturningCustomer(false);
  };

  // Date/Time picker states
  const [pickupDate, setPickupDate] = useState(null);
  const [pickupTime, setPickupTime] = useState(null);
  const [flightTimePicker, setFlightTimePicker] = useState(null);
  const [returnDatePicker, setReturnDatePicker] = useState(null);
  const [returnTimePicker, setReturnTimePicker] = useState(null);
  const [isReturnTrip, setIsReturnTrip] = useState(false);

  const [pricing, setPricing] = useState({
    distance: 0,
    basePrice: 0,
    airportFee: 0,
    nightSurcharge: 0,
    oversizedLuggageFee: 0,
    childSeatFee: 0,
    passengerFee: 0,
    vehicleFee: 0,
    vehicleType: 'five-seat',
    stripeFee: 0,
    subtotal: 0,
    totalPrice: 0,
    fareVersion: null,
    calculating: false
  });

  const [vehicleQuotes, setVehicleQuotes] = useState({});
  const [availabilityError, setAvailabilityError] = useState('');

  // NOTE: the promo code UI was removed deliberately. /api/validate-promo
  // returned a discount and the page told the customer "You saved $X", but the
  // discount was never subtracted from the amount charged, never sent to the
  // server with the booking, and the code's use_count was never incremented —
  // so customers were told they had saved money and then billed in full.
  // Do NOT re-add the input until discounts are applied server-side in
  // api/bookings.js, which is the only place the charged price is decided.

  const [isProcessingPayment, setIsProcessingPayment] = useState(false);
  const [showBookingDetails, setShowBookingDetails] = useState(false);
  const bookingDetailsRef = useRef(null);

  const finalTotal = pricing.totalPrice;
  const pickupNoticeHours = hoursUntilPickup(formData.date, formData.time);
  const hasInsufficientNotice = pickupNoticeHours != null && pickupNoticeHours < MIN_BOOKING_NOTICE_HOURS;

  const passengerCount = parseInt(formData.passengers, 10) || 1;
  const luggageUnits = luggageUnitsOf(formData.checkedBags, formData.cabinBags);
  const needsBiggerVehicleForLuggage = luggageUnits > FIVE_SEAT_MAX_LUGGAGE_UNITS;
  const needsTwelveSeatForLuggage = passengerCount < 6
    && (passengerCount >= 4 || needsBiggerVehicleForLuggage)
    && luggageUnits > sevenSeatMaxLuggageUnits(passengerCount);
  // Checked and cabin bags are required; backpacks are optional.
  const luggageMissing = [formData.checkedBags, formData.cabinBags].some(v => v === '' || v == null);
  const canChooseVehicle = passengerCount <= 3 && !needsBiggerVehicleForLuggage;
  const isAirportTrip = AIRPORT_ADDRESS.test(formData.pickupAddress || '') || AIRPORT_ADDRESS.test(formData.dropoffAddress || '');
  const flightMissing = isAirportTrip && !isValidFlightNumber(formData.flightNumber);
  const otherAirportError = (isOtherAirport(formData.pickupAddress) || isOtherAirport(formData.dropoffAddress))
    ? `We only operate in Auckland, so the only airport we serve is Auckland Airport. We can't take bookings for other airports. Questions? Call us on ${siteConfig.phone || '021 743 321'}.`
    : '';
  const returnFlightMissing = isAirportTrip && !!(formData.returnDate && formData.returnTime) && !isValidFlightNumber(formData.returnFlightNumber);
  const vehicleLabels = {
    'five-seat': '5 Seats',
    'seven-seat': '7 Seats',
    'twelve-seat': '12 Seats'
  };

  useEffect(() => {
    const automaticVehicle = passengerCount >= 6 || needsTwelveSeatForLuggage
      ? 'twelve-seat'
      : (passengerCount >= 4 || needsBiggerVehicleForLuggage ? 'seven-seat' : null);
    if (automaticVehicle) {
      setFormData(prev => prev.vehicleType === automaticVehicle
        ? prev
        : { ...prev, vehicleType: automaticVehicle });
    } else if (!['five-seat', 'seven-seat'].includes(formData.vehicleType)) {
      setFormData(prev => ({ ...prev, vehicleType: 'five-seat' }));
    }
  }, [passengerCount, needsBiggerVehicleForLuggage, needsTwelveSeatForLuggage, formData.vehicleType]);

  // Calculate price when key fields change
  const priceCalcRef = useRef(0); // Guard against stale API responses
  const priceCalcTimerRef = useRef(null);
  useEffect(() => {
    if (formData.pickupAddress && formData.dropoffAddress && formData.serviceType) {
      // Debounce price calculation to avoid hammering API when multiple fields change at once
      if (priceCalcTimerRef.current) clearTimeout(priceCalcTimerRef.current);
      priceCalcTimerRef.current = setTimeout(() => {
        calculatePrice();
      }, 400);
    }
    return () => clearTimeout(priceCalcTimerRef.current);
  }, [formData.pickupAddress, formData.dropoffAddress, formData.passengers, formData.serviceType, formData.date, formData.time, formData.returnDate, formData.returnTime, formData.vipAirportPickup, formData.oversizedLuggage, formData.cabinBags, formData.checkedBags, formData.oversizedLuggageCount, formData.childSeats, formData.boosterSeats, formData.vehicleType]);

  const calculatePrice = async () => {
    const requestId = ++priceCalcRef.current;
    setPricing(prev => ({ ...prev, calculating: true }));

    try {
      const hasReturnTrip = !!(formData.returnDate && formData.returnTime);
      const quoteRequest = {
        serviceType: formData.serviceType,
        vehicleType: formData.vehicleType,
        date: formData.date,
        returnDate: formData.returnDate,
        pickupTime: formData.time,
        returnTime: formData.returnTime,
        pickupAddress: formData.pickupAddress,
        dropoffAddress: formData.dropoffAddress,
        passengers: parseInt(formData.passengers) || 1,
        vipAirportPickup: formData.vipAirportPickup,
        oversizedLuggage: formData.oversizedLuggage,
        cabinBags: formData.cabinBags,
        checkedBags: formData.checkedBags,
        oversizedLuggageCount: formData.oversizedLuggageCount,
        childSeats: formData.childSeats,
        boosterSeats: formData.boosterSeats,
        bookReturn: hasReturnTrip
      };
      const alternativeVehicle = formData.vehicleType === 'seven-seat' ? 'five-seat' : 'seven-seat';
      const [response, alternativeResponse] = await Promise.all([
        axios.post(API + '/calculate-price', quoteRequest, { timeout: 12000 }),
        canChooseVehicle
          ? axios.post(API + '/calculate-price', { ...quoteRequest, vehicleType: alternativeVehicle }, { timeout: 12000 })
          : Promise.resolve(null)
      ]);

      // Discard stale response if a newer request was fired
      if (requestId !== priceCalcRef.current) return;

      const data = response.data;
      setAvailabilityError('');
      if (canChooseVehicle) {
        const alternativeData = alternativeResponse?.data;
        setVehicleQuotes({
          [formData.vehicleType]: data,
          ...(alternativeData ? { [alternativeVehicle]: alternativeData } : {})
        });
      } else {
        setVehicleQuotes({});
      }
      setPricing({
        distance: data.distance,
        basePrice: data.basePrice,
        airportFee: data.airportFee,
        nightSurcharge: data.nightSurcharge || 0,
        oversizedLuggageFee: data.oversizedLuggageFee,
        childSeatFee: data.childSeatFee,
        passengerFee: data.passengerFee,
        vehicleFee: data.vehicleFee || 0,
        vehicleType: data.vehicleType || formData.vehicleType,
        stripeFee: data.stripeFee ?? Math.round(((data.subtotal * 0.029) + 0.30) * 100) / 100,
        subtotal: data.subtotal,
        totalPrice: data.totalPrice,
        // Passed through on the booking so the server can restore the
        // admin-only fuel breakdown on the saved record.
        fareVersion: data.fareVersion || null,
        calculating: false
      });
      trackEvent('quote_calculated');
    } catch (error) {
      if (requestId !== priceCalcRef.current) return;
      console.error('Error calculating price:', error);
      const unavailable = ['VEHICLE_UNAVAILABLE', 'OUTSIDE_SERVICE_AREA'].includes(error.response?.data?.code)
        ? error.response.data.detail
        : '';
      setAvailabilityError(unavailable);
      setPricing(prev => ({ ...prev, calculating: false, totalPrice: unavailable ? 0 : prev.totalPrice }));
      toast.error(unavailable || 'Unable to calculate distance. Please check addresses.');
    }
  };

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
  };

  const handleSelectChange = (name, value) => {
    setFormData(prev => ({ ...prev, [name]: value }));
  };


  const clearReturnTrip = () => {
    setIsReturnTrip(false);
    setReturnDatePicker(null);
    setReturnTimePicker(null);
    setFormData(prev => ({ ...prev, returnDate: '', returnTime: '', returnFlightNumber: '' }));
  };

  const revealBookingDetails = () => {
    if (otherAirportError) {
      toast.error(otherAirportError);
      return;
    }
    if (hasInsufficientNotice) {
      toast.error(`Online bookings need at least ${MIN_BOOKING_NOTICE_HOURS} hours notice. For anything sooner, please call us on ${siteConfig.phone || '021 743 321'}.`);
      return;
    }
    if (luggageMissing) {
      toast.error('Please enter your checked bags and cabin bags (enter 0 if none).');
      document.getElementById('checkedBags')?.focus();
      return;
    }
    setShowBookingDetails(true);
    window.setTimeout(() => bookingDetailsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 0);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    // Prevent double-submit while processing
    if (isProcessingPayment) return;

    if (!formData.serviceType) { toast.error('Please select a service type'); return; }
    if (!formData.pickupAddress || !formData.dropoffAddress) { toast.error('Please enter both pickup and drop-off addresses'); return; }
    if (!formData.date || !formData.time) { toast.error('Please select pickup date and time'); return; }
    if (hasInsufficientNotice) { toast.error(`Online bookings need at least ${MIN_BOOKING_NOTICE_HOURS} hours notice. For anything sooner, please call us on ${siteConfig.phone || '021 743 321'}.`); return; }
    if (luggageMissing) { toast.error('Please enter your checked bags and cabin bags (enter 0 if none).'); return; }
    if (otherAirportError) { toast.error(otherAirportError); return; }
    if (availabilityError) { toast.error(availabilityError); return; }
    if (!formData.name || !formData.email || !formData.phone) { toast.error('Please fill in all contact information'); return; }

    // Validate return trip fields
    const hasReturnTrip = !!(formData.returnDate && formData.returnTime);

    // Catch case where customer enters return flight number but forgets date/time
    if (formData.returnFlightNumber && formData.returnFlightNumber.trim() && !hasReturnTrip) {
      toast.error('You entered a return flight number but no return date and time. Please add return date and time, or clear the flight number for a one-way trip.');
      return;
    }

    if (flightMissing) {
      toast.error('Please enter your flight number (e.g. NZ123). We use it to track your flight.');
      document.getElementById('flightNumber')?.focus();
      return;
    }
    if (returnFlightMissing) {
      toast.error('Please enter your return flight number (e.g. NZ456). We use it to track your flight.');
      document.getElementById('returnFlightNumber')?.focus();
      return;
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(formData.email)) { toast.error('Please enter a valid email address'); return; }
    if (pricing.totalPrice === 0) { toast.error('Please wait for price calculation to complete'); return; }

    setIsProcessingPayment(true);

    try {
      // Map simplified fields to backend-expected fields for compatibility
      const bookingData = {
        ...formData,
        bookReturn: hasReturnTrip,
        // Map simplified flight fields to backend-expected fields
        departureFlightNumber: formData.flightNumber,
        arrivalFlightNumber: formData.flightNumber,
        flightArrivalNumber: formData.flightNumber,
        flightArrivalTime: formData.flightTime,
        flightDepartureNumber: formData.flightNumber,
        flightDepartureTime: formData.flightTime,
        // Map returnFlightNumber to the field the backend expects
        returnDepartureFlightNumber: formData.returnFlightNumber,
        returnFlightNumber: formData.returnFlightNumber,
        pricing: pricing,
        status: 'pending',
        language: i18n.language,
        // First-touch attribution: which SEO page earned this booking.
        attribution: getAttribution(),
        createdAt: new Date()
      };

      trackEvent('booking_submitted');
      const bookingResponse = await axios.post(`${API}/bookings`, bookingData, { timeout: 15000 });
      const booking = bookingResponse.data;

      saveCustomerDetails();

      try {
        const checkoutResponse = await axios.post(`${API}/payment/create-checkout`, {
          booking_id: booking.id,
          origin_url: window.location.origin
        }, { timeout: 15000 });
        if (checkoutResponse.data?.url) {
          window.location.href = checkoutResponse.data.url;
        } else {
          setIsProcessingPayment(false);
          toast.success(`Booking #${booking.referenceNumber || booking.id?.slice(0, 8)} created! We'll email you a payment link shortly.`);
        }
      } catch (paymentError) {
        setIsProcessingPayment(false);
        const ref = booking?.referenceNumber || booking?.id?.slice(0, 8);
        toast.success(`Booking #${ref} created! Payment redirect failed - we'll contact you with payment details.`);
      }
    } catch (error) {
      console.error('Error submitting booking:', error);
      setIsProcessingPayment(false);
      const status = error.response?.status;
      const data = error.response?.data || {};
      const detail = data.detail ?? data.message ?? data.error;
      let msg = 'Failed to submit booking. Please try again.';
      if (!error.response) {
        msg = 'Cannot reach server. Check your connection or try again later.';
      } else if (Array.isArray(detail)) {
        const parts = detail.map((e) => {
          const field = Array.isArray(e.loc) ? e.loc[e.loc.length - 1] : null;
          return field && e.msg ? `${field}: ${e.msg}` : (e.msg || e.loc?.join('.'));
        }).filter(Boolean);
        msg = parts.length ? parts.slice(0, 3).join('. ') : msg;
      } else if (typeof detail === 'string' && detail.trim()) {
        msg = detail;
      } else if (status === 404) {
        msg = 'Booking service unavailable. Please contact us.';
      } else if (status) {
        msg = `Booking failed (${status}). ${typeof detail === 'string' ? detail : 'Please try again.'}`;
      }
      toast.error(msg);
    }
  };

  if (siteConfig.maintenanceMode === true) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-gray-900 via-black to-gray-900 flex items-center justify-center px-4">
        <SEO title="Under Maintenance - Book A Ride NZ" description="Online booking is temporarily under maintenance." canonical="/book-now" />
        <div className="max-w-lg text-center">
          <div className="inline-flex items-center justify-center w-20 h-20 rounded-full bg-amber-500/20 mb-8">
            <Wrench className="w-10 h-10 text-amber-400" />
          </div>
          <h1 className="text-3xl md:text-4xl font-bold text-white mb-4">Under Maintenance</h1>
          <p className="text-xl text-gray-300 mb-8">
            Online booking is temporarily unavailable while we update our systems. Please call or email us to make your booking.
          </p>
          <div className="space-y-4 text-gray-400">
            <p><a href={`mailto:${siteConfig.email}`} className="text-gold hover:underline">{siteConfig.email}</a></p>
            {siteConfig.phone && <p><a href={`tel:${siteConfig.phone}`} className="text-gold hover:underline">{siteConfig.phone}</a></p>}
          </div>
          <Link to="/" className="inline-block mt-10 px-8 py-3 bg-gold text-black font-semibold rounded-lg hover:bg-yellow-500 transition-colors">
            Return to Home
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-white">
      {isProcessingPayment && <LoadingSpinner message="Processing your booking..." />}
      <SEO
        title="Book Your Airport Shuttle Now - Instant Quote & Online Booking"
        description="Book your airport shuttle online with instant live pricing. Auckland, Hamilton, Whangarei airport transfers. Easy online booking, secure payment, live price calculator. Book your shuttle service now!"
        keywords="book airport shuttle, book airport transfer, online shuttle booking, airport shuttle booking online, instant quote shuttle, book shuttle Auckland, airport transfer booking, shuttle service booking"
        canonical="/book-now"
      />
      {/* Hero Section */}
      <section className="pt-32 pb-16 bg-gradient-to-br from-gray-900 via-black to-gray-900 relative overflow-hidden">
        <div className="absolute inset-0">
          <img
            src="https://images.unsplash.com/photo-1469854523086-cc02fe5d8800?auto=format&fit=crop&w=1920&q=80&fm=webp"
            alt="Road trip scenic drive"
            className="w-full h-full object-cover"
            fetchPriority="high"
            loading="eager"
          />
          <div className="absolute inset-0 bg-gradient-to-b from-gray-900/70 via-gray-900/60 to-gray-900" />
        </div>
        <div className="container mx-auto px-4 relative z-10">
          <div className="max-w-3xl mx-auto text-center">
            <div className="inline-block mb-4">
              <span className="bg-gold/20 text-gold text-sm font-semibold px-4 py-2 rounded-full border border-gold/30">
                INSTANT ONLINE BOOKING
              </span>
            </div>
            <h1 className="text-5xl md:text-6xl font-bold text-white mb-4">
              Book Your <span className="text-gold">Ride</span>
            </h1>
            <p className="text-xl text-white/80">
              Get instant pricing with our live calculator - No hidden fees
            </p>
          </div>
        </div>
      </section>

      {/* Trust Bar — Conversion boosters */}
      <section className="bg-white border-b border-gray-100">
        <div className="container mx-auto px-4 py-4">
          <div className="flex flex-wrap items-center justify-center gap-6 md:gap-10 text-sm text-gray-600">
            <div className="flex items-center gap-2">
              <CheckCircle className="w-4 h-4 text-green-500" />
              <span className="font-medium">Fixed Price Guarantee</span>
            </div>
            <div className="flex items-center gap-2">
              <CheckCircle className="w-4 h-4 text-green-500" />
              <span className="font-medium">Free Cancellation (24hr)</span>
            </div>
            <div className="flex items-center gap-2">
              <CheckCircle className="w-4 h-4 text-green-500" />
              <span className="font-medium">Flight Monitoring Included</span>
            </div>
            <div className="flex items-center gap-2">
              <CheckCircle className="w-4 h-4 text-green-500" />
              <span className="font-medium">24/7 Service</span>
            </div>
          </div>
        </div>
      </section>

      {/* Booking Form */}
      <section className="py-16 bg-gray-50">
        <div className="container mx-auto px-4">
          <div className="max-w-5xl mx-auto">
            <form onSubmit={handleSubmit}>
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
                {/* Main Form */}
                <div className="lg:col-span-2 space-y-6">
                  <Card className="border-2 border-gray-200 shadow-lg">
                    <CardContent className="p-8">
                      <h2 className="text-2xl font-bold text-gray-900 mb-6">Trip Details</h2>

                      {/* Pickup Address */}
                      <div className="space-y-2 mb-6">
                        <Label htmlFor="pickupAddress" className="flex items-center space-x-2">
                          <MapPin className="w-4 h-4 text-gold" />
                          <span>Pickup Location *</span>
                        </Label>
                        <GoogleAddressInput
                          id="pickupAddress"
                          value={formData.pickupAddress}
                          onChange={(val) => setFormData(prev => ({ ...prev, pickupAddress: val }))}
                          onSelect={(val) => setFormData(prev => ({ ...prev, pickupAddress: val }))}
                          placeholder="Start typing your address..."
                          required
                        />
                      </div>

                      {/* Drop-off Address */}
                      <div className="space-y-2 mb-6">
                        <Label htmlFor="dropoffAddress" className="flex items-center space-x-2">
                          <MapPin className="w-4 h-4 text-gold" />
                          <span>Drop-off Location *</span>
                        </Label>
                        {/* Quick address buttons */}
                        <div className="flex flex-wrap gap-2 mb-2">
                          {DROPOFF_QUICK_ADDRESSES.map((qa, i) => (
                            <button
                              key={i}
                              type="button"
                              onClick={() => setFormData(prev => ({ ...prev, dropoffAddress: qa.address }))}
                              className={`text-xs px-3 py-1.5 rounded-full border transition-colors ${
                                formData.dropoffAddress === qa.address
                                  ? 'bg-gold text-black border-gold'
                                  : 'bg-white text-gray-600 border-gray-300 hover:border-gold hover:text-gold'
                              }`}
                            >
                              {qa.label}
                            </button>
                          ))}
                          <Link
                            to="/hobbiton-tours"
                            onClick={() => trackEvent('hobbiton_tours_click', { source: 'booking_chip' })}
                            className="text-xs px-3 py-1.5 rounded-full border border-gold bg-gold/10 text-gray-900 hover:bg-gold hover:text-black transition-colors"
                          >
                            Hobbiton day tour →
                          </Link>
                        </div>
                        <GoogleAddressInput
                          id="dropoffAddress"
                          value={formData.dropoffAddress}
                          onChange={(val) => setFormData(prev => ({ ...prev, dropoffAddress: val }))}
                          onSelect={(val) => setFormData(prev => ({ ...prev, dropoffAddress: val }))}
                          placeholder="Start typing destination..."
                          required
                        />
                        {otherAirportError && (
                          <div className="mt-3 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700" role="alert">
                            <p className="font-semibold">Auckland Airport only</p>
                            <p className="mt-1">{otherAirportError}</p>
                          </div>
                        )}
                        {HOBBITON_DESTINATION.test(formData.dropoffAddress || '') && (
                          <div className="mt-3 rounded-lg border border-gold bg-gold/10 p-4 text-sm text-gray-800">
                            <p className="font-semibold text-gray-900">Going to Hobbiton?</p>
                            <p className="mt-1">
                              Our fixed-price day tour is usually better value than two one-way trips: return from anywhere in Auckland,
                              your driver waits during the tour, up to 10 hours, from $700 per vehicle (GST incl.). Waitomo add-on available.
                            </p>
                            <Link
                              to="/hobbiton-tours"
                              onClick={() => trackEvent('hobbiton_tours_click', { source: 'booking_dropoff_match' })}
                              className="inline-block mt-2 font-semibold text-gray-900 underline hover:text-gold"
                            >
                              See Hobbiton day tour packages →
                            </Link>
                          </div>
                        )}
                      </div>

                      {/* Date & Time */}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
                        <div className="space-y-2">
                          <Label className="flex items-center space-x-2">
                            <Calendar className="w-4 h-4 text-gold" />
                            <span>Pickup Date *</span>
                          </Label>
                          <CustomDatePicker
                            selected={pickupDate}
                            onChange={(date) => {
                              setPickupDate(date);
                              if (date) {
                                const year = date.getFullYear();
                                const month = String(date.getMonth() + 1).padStart(2, '0');
                                const day = String(date.getDate()).padStart(2, '0');
                                setFormData(prev => ({ ...prev, date: `${year}-${month}-${day}` }));
                              }
                            }}
                            placeholder="Select pickup date"
                            required
                          />
                        </div>
                        <div className="space-y-2">
                          <Label className="flex items-center space-x-2">
                            <Clock className="w-4 h-4 text-gold" />
                            <span>Pickup Time *</span>
                          </Label>
                          <CustomTimePicker
                            selected={pickupTime}
                            onChange={(time) => {
                              setPickupTime(time);
                              if (time) {
                                const hours = time.getHours().toString().padStart(2, '0');
                                const minutes = time.getMinutes().toString().padStart(2, '0');
                                setFormData(prev => ({ ...prev, time: `${hours}:${minutes}` }));
                              }
                            }}
                            placeholder="Select pickup time"
                            required
                          />
                        </div>
                      </div>

                      {hasInsufficientNotice && (
                        <div className="mb-6 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800" role="alert">
                          Online bookings need at least {MIN_BOOKING_NOTICE_HOURS} hours notice. For anything sooner, please call us on{' '}
                          <a href={`tel:${siteConfig.phone || '021 743 321'}`} className="font-semibold underline">{siteConfig.phone || '021 743 321'}</a>.
                        </div>
                      )}

                      {/* Passengers */}
                      <div className="space-y-2 mb-6">
                        <Label htmlFor="passengers" className="flex items-center space-x-2">
                          <Users className="w-4 h-4 text-gold" />
                          <span>Number of Passengers *</span>
                        </Label>
                        <Select
                          value={formData.passengers}
                          onValueChange={(value) => handleSelectChange('passengers', value)}
                          required
                        >
                          <SelectTrigger className="transition-all duration-200 focus:ring-2 focus:ring-gold">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {[1,2,3,4,5,6,7,8,9,10,11].map(num => (
                              <SelectItem key={num} value={num.toString()}>{num} {num === 1 ? 'Passenger' : 'Passengers'}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <p className="text-xs text-gray-500 mt-1">The quote automatically selects a vehicle for the group size. Larger vehicles include ordinary checked luggage.</p>
                      </div>

                      {/* Luggage (required) */}
                      <div className="mb-6 bg-blue-50 p-4 rounded-lg border border-blue-200">
                        <p className="font-semibold text-gray-900 flex items-center gap-2 mb-1">
                          <Luggage className="w-4 h-4" /> Luggage *
                        </p>
                        <p className="text-xs text-gray-600 mb-3">Checked and cabin bags are required so we send a vehicle with enough room. Enter 0 if you have none.</p>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                          <div>
                            <Label htmlFor="checkedBags" className="text-sm font-medium text-gray-900">Checked bags *</Label>
                            <Input
                              id="checkedBags"
                              type="number"
                              min="0"
                              max="20"
                              inputMode="numeric"
                              placeholder="0"
                              required
                              value={formData.checkedBags}
                              onChange={(e) => {
                                const raw = e.target.value;
                                setFormData(prev => ({
                                  ...prev,
                                  checkedBags: raw === '' ? '' : Math.max(0, Math.min(20, parseInt(raw, 10) || 0)),
                                }));
                              }}
                              className={'mt-1 bg-white ' + (formData.checkedBags === '' ? 'border-amber-400' : '')}
                            />
                            <p className="text-[11px] text-gray-500 mt-1">Large suitcases that go in the hold</p>
                          </div>
                          <div>
                            <Label htmlFor="cabinBags" className="text-sm font-medium text-gray-900">Cabin bags *</Label>
                            <Input
                              id="cabinBags"
                              type="number"
                              min="0"
                              max="20"
                              inputMode="numeric"
                              placeholder="0"
                              required
                              value={formData.cabinBags}
                              onChange={(e) => {
                                const raw = e.target.value;
                                setFormData(prev => ({
                                  ...prev,
                                  cabinBags: raw === '' ? '' : Math.max(0, Math.min(20, parseInt(raw, 10) || 0)),
                                }));
                              }}
                              className={'mt-1 bg-white ' + (formData.cabinBags === '' ? 'border-amber-400' : '')}
                            />
                            <p className="text-[11px] text-gray-500 mt-1">Carry-on wheelie bags</p>
                          </div>
                          <div>
                            <Label htmlFor="smallBags" className="text-sm font-medium text-gray-900">Backpacks / small bags <span className="font-normal text-gray-500">(optional)</span></Label>
                            <Input
                              id="smallBags"
                              type="number"
                              min="0"
                              max="20"
                              inputMode="numeric"
                              placeholder="0"
                              value={formData.smallBags}
                              onChange={(e) => {
                                const raw = e.target.value;
                                setFormData(prev => ({
                                  ...prev,
                                  smallBags: raw === '' ? '' : Math.max(0, Math.min(20, parseInt(raw, 10) || 0)),
                                }));
                              }}
                              className="mt-1 bg-white"
                            />
                            <p className="text-[11px] text-gray-500 mt-1">Fits at your feet, no extra space needed</p>
                          </div>
                        </div>
                        {needsTwelveSeatForLuggage && (
                          <p className="text-xs text-blue-800 mt-3">This much luggage won't fit in our 7-seater with your group, so the quote uses our 12-seater automatically. In a 7-seater, passengers plus bags can total 11, e.g. 4 people with 7 bags or 5 people with 6 (a cabin bag counts as half).</p>
                        )}
                        {needsBiggerVehicleForLuggage && !needsTwelveSeatForLuggage && passengerCount < 4 && (
                          <p className="text-xs text-blue-800 mt-3">This much luggage needs our 7-seater, so the quote uses it automatically.</p>
                        )}
                      </div>

                      {/* Flight Details & Return Journey */}
                      <div className="bg-gray-50 p-6 rounded-lg mb-6 border border-gray-200">
                        {showBookingDetails && (
                          <div ref={bookingDetailsRef}>
                            <h3 className="text-lg font-semibold text-gray-900 mb-2">Flight Details</h3>
                            <p className="text-xs text-amber-700 bg-amber-50 p-2 rounded mb-4">
                              <strong>Important:</strong> A flight number is required for trips to or from the airport, so we can track your flight and adjust the pickup if it changes.
                            </p>

                            {/* Flight Number and Flight Time */}
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
                              <div className="space-y-2">
                                <Label htmlFor="flightNumber" className="flex items-center space-x-2">
                                  <Plane className="w-4 h-4 text-gold" />
                                  <span>Flight Number {isAirportTrip
                                    ? <span className="text-red-600">*</span>
                                    : <span className="text-sm font-normal text-gray-500">(optional)</span>}</span>
                                </Label>
                                <Input
                                  id="flightNumber"
                                  name="flightNumber"
                                  value={formData.flightNumber}
                                  onChange={handleChange}
                                  placeholder="e.g., NZ123"
                                  aria-required={isAirportTrip}
                                  aria-invalid={flightMissing && !!formData.flightNumber}
                                  className={`transition-all duration-200 focus:ring-2 focus:ring-gold ${flightMissing ? 'border-amber-400 bg-amber-50' : ''}`}
                                />
                                {flightMissing && formData.flightNumber && (
                                  <p className="text-xs text-amber-700">Please check the flight number, e.g. NZ123 or QF144.</p>
                                )}
                              </div>
                              <div className="space-y-2">
                                <Label className="flex items-center space-x-2">
                                  <Clock className="w-4 h-4 text-gold" />
                                  <span>Flight Time</span>
                                </Label>
                                <CustomTimePicker
                                  selected={flightTimePicker}
                                  onChange={(time) => {
                                    setFlightTimePicker(time);
                                    if (time) {
                                      const hours = time.getHours().toString().padStart(2, '0');
                                      const minutes = time.getMinutes().toString().padStart(2, '0');
                                      setFormData(prev => ({ ...prev, flightTime: `${hours}:${minutes}` }));
                                    }
                                  }}
                                  placeholder="Select flight time"
                                />
                              </div>
                            </div>

                          </div>
                        )}

                        {/* Trip type and optional return journey */}
                        <div className={showBookingDetails ? "border-t border-gray-200 pt-4" : ""}>
                          <p className="text-sm font-semibold text-gray-800 mb-2">Trip type</p>
                          <div className="grid grid-cols-2 gap-2 mb-4" role="group" aria-label="Trip type">
                            <button
                              type="button"
                              onClick={clearReturnTrip}
                              className={`rounded-lg border-2 px-4 py-3 text-sm font-semibold transition-colors ${!isReturnTrip ? 'border-gold bg-gold/10 text-gray-900' : 'border-gray-200 bg-white text-gray-600 hover:border-gold/50'}`}
                            >
                              One Way
                            </button>
                            <button
                              type="button"
                              onClick={() => setIsReturnTrip(true)}
                              className={`rounded-lg border-2 px-4 py-3 text-sm font-semibold transition-colors ${isReturnTrip ? 'border-purple-500 bg-purple-100 text-purple-900' : 'border-gray-200 bg-white text-gray-600 hover:border-purple-300'}`}
                            >
                              Return Trip
                            </button>
                          </div>

                          {isReturnTrip && (
                            <div className="rounded-xl border-2 border-purple-300 bg-purple-50 p-5 shadow-sm">
                              <div className="flex items-start justify-between gap-4 mb-4">
                                <div>
                                  <h4 className="text-lg font-bold text-purple-900">↩ Return Trip</h4>
                                  <p className="text-xs text-purple-700 mt-1">Both journeys will be included in your quote.</p>
                                </div>
                                <button type="button" onClick={clearReturnTrip} className="text-sm font-semibold text-purple-700 underline hover:text-purple-900">
                                  Remove return trip
                                </button>
                              </div>

                              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-4">
                                <div className="space-y-2">
                                  <Label className="flex items-center space-x-2">
                                    <Calendar className="w-4 h-4 text-purple-600" />
                                    <span>Return Date</span>
                                  </Label>
                                  <CustomDatePicker
                                    selected={returnDatePicker}
                                    onChange={(date) => {
                                      setReturnDatePicker(date);
                                      if (date) {
                                        const year = date.getFullYear();
                                        const month = String(date.getMonth() + 1).padStart(2, '0');
                                        const day = String(date.getDate()).padStart(2, '0');
                                        setFormData(prev => ({ ...prev, returnDate: `${year}-${month}-${day}` }));
                                      } else {
                                        setFormData(prev => ({ ...prev, returnDate: '' }));
                                      }
                                    }}
                                    placeholder="Select return date"
                                    minDate={pickupDate || new Date()}
                                  />
                                </div>
                                <div className="space-y-2">
                                  <Label className="flex items-center space-x-2">
                                    <Clock className="w-4 h-4 text-purple-600" />
                                    <span>Return Time</span>
                                  </Label>
                                  <CustomTimePicker
                                    selected={returnTimePicker}
                                    onChange={(time) => {
                                      setReturnTimePicker(time);
                                      if (time) {
                                        const hours = time.getHours().toString().padStart(2, '0');
                                        const minutes = time.getMinutes().toString().padStart(2, '0');
                                        setFormData(prev => ({ ...prev, returnTime: `${hours}:${minutes}` }));
                                      } else {
                                        setFormData(prev => ({ ...prev, returnTime: '' }));
                                      }
                                    }}
                                    placeholder="Select return time"
                                  />
                                </div>
                              </div>

                              {showBookingDetails && (
                                <div className="space-y-2 border-t border-purple-200 pt-4">
                                  <Label htmlFor="returnFlightNumber" className="flex items-center space-x-2">
                                    <Plane className="w-4 h-4 text-purple-600" />
                                    <span>Return Flight Number {isAirportTrip
                                      ? <span className="text-red-600">*</span>
                                      : <span className="text-sm font-normal text-purple-700">(optional)</span>}</span>
                                  </Label>
                                  <Input id="returnFlightNumber" name="returnFlightNumber" value={formData.returnFlightNumber} onChange={handleChange} placeholder="e.g., NZ456" aria-required={isAirportTrip} className={`bg-white transition-all duration-200 focus:ring-2 focus:ring-purple-400 ${returnFlightMissing ? 'border-amber-400 bg-amber-50' : ''}`} />
                                </div>
                              )}

                              <p className="text-xs text-purple-800 mt-4">
                                Return route: <strong>{formData.dropoffAddress || 'drop-off location'}</strong> → <strong>{formData.pickupAddress || 'pickup location'}</strong>
                              </p>
                            </div>
                          )}
                        </div>
                      </div>
                    </CardContent>
                  </Card>

                  {showBookingDetails && (
                    <div>
                      {/* Contact Information */}
                      <Card className="border-2 border-gray-200 shadow-lg">
                        <CardContent className="p-8">
                          <div className="flex items-center justify-between mb-6">
                            <h2 className="text-2xl font-bold text-gray-900">Contact Information</h2>
                            {isReturningCustomer && (
                              <div className="flex items-center gap-2">
                                <span className="text-sm text-green-600 font-medium">Welcome back!</span>
                                <button type="button" onClick={clearSavedCustomer} className="text-xs text-gray-400 hover:text-red-500 underline">Not you?</button>
                              </div>
                            )}
                          </div>

                          <div className="space-y-6">
                            <div className="space-y-2">
                              <Label htmlFor="name" className="flex items-center space-x-2">
                                <User className="w-4 h-4 text-gold" />
                                <span>Full Name *</span>
                              </Label>
                              <Input id="name" name="name" value={formData.name} onChange={handleChange} placeholder="John Doe" required className="transition-all duration-200 focus:ring-2 focus:ring-gold" />
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                              <div className="space-y-2">
                                <Label htmlFor="email" className="flex items-center space-x-2">
                                  <Mail className="w-4 h-4 text-gold" />
                                  <span>Email *</span>
                                </Label>
                                <Input id="email" name="email" type="email" value={formData.email} onChange={handleChange} placeholder="john@example.com" required className="transition-all duration-200 focus:ring-2 focus:ring-gold" />
                              </div>
                              <div className="space-y-2">
                                <Label htmlFor="phone" className="flex items-center space-x-2">
                                  <Phone className="w-4 h-4 text-gold" />
                                  <span>Phone *</span>
                                </Label>
                                <Input id="phone" name="phone" type="tel" value={formData.phone} onChange={handleChange} placeholder="021 123 4567" required className="transition-all duration-200 focus:ring-2 focus:ring-gold" />
                              </div>
                            </div>

                            {/* Notification Preference */}
                            <div className="space-y-2">
                              <Label htmlFor="notes">Special Requests / Notes</Label>
                              <Textarea id="notes" name="notes" value={formData.notes} onChange={handleChange} placeholder="Any special requirements or notes..." rows={3} className="transition-all duration-200 focus:ring-2 focus:ring-gold" />
                            </div>
                          </div>
                        </CardContent>
                      </Card>
                    </div>
                  )}
                </div>

                {/* Price Summary - Right Side */}
                <div className="lg:col-span-1">
                  <Card className="border-2 border-gold/30 sticky top-24 shadow-lg">
                    <CardContent className="p-8">
                      <div className="flex items-center space-x-2 mb-6">
                        <DollarSign className="w-6 h-6 text-gold" />
                        <h2 className="text-2xl font-bold text-gray-900">Price Estimate</h2>
                      </div>

                      {pricing.calculating ? (
                        <div className="text-center py-8">
                          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-gold mx-auto mb-4"></div>
                          <p className="text-gray-600">Calculating your quote...</p>
                        </div>
                      ) : otherAirportError ? (
                        <div className="text-center py-8 rounded-xl border border-red-200 bg-red-50 px-4">
                          <p className="font-semibold text-red-700">Auckland Airport only</p>
                          <p className="text-sm text-red-600 mt-2">{otherAirportError}</p>
                        </div>
                      ) : pricing.totalPrice > 0 ? (
                        <div className="space-y-4">
                          {canChooseVehicle ? (
                            <div className="rounded-xl border border-gold/30 bg-gold/5 p-4">
                              <p className="font-semibold text-gray-900 mb-1">Choose your vehicle</p>
                              <p className="text-xs text-gray-600 mb-3">
                                Prices start from {vehicleQuotes['five-seat'] ? '$' + vehicleQuotes['five-seat'].totalPrice.toFixed(2) : 'the standard fare'}. Standard 5-Seater is selected by default. Select the Comfort 7-Seater to see its current price.
                              </p>
                              <div className="grid grid-cols-1 gap-3">
                                {[
                                  { value: 'five-seat', title: 'Standard 5-Seater', note: '1–3 passengers · up to 3 checked bags' },
                                  { value: 'seven-seat', title: 'Comfort 7-Seater', note: 'More room · ordinary luggage included' },
                                ].map(option => {
                                  const optionQuote = vehicleQuotes[option.value];
                                  return (
                                    <button
                                      key={option.value}
                                      type="button"
                                      onClick={() => handleSelectChange('vehicleType', option.value)}
                                      className={'w-full text-left rounded-xl border-2 bg-white p-4 transition-colors ' + (formData.vehicleType === option.value ? 'border-gold ring-2 ring-gold/20' : 'border-gray-200 hover:border-gold/60')}
                                    >
                                      <span className="flex items-center justify-between gap-3">
                                        <span>
                                          <span className="block font-semibold text-gray-900">{option.title}</span>
                                          <span className="block text-xs text-gray-600 mt-1">{option.note}</span>
                                        </span>
                                        <span className="text-lg font-bold text-gold">
                                          {optionQuote ? '$' + optionQuote.totalPrice.toFixed(2) : '—'}
                                        </span>
                                      </span>
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          ) : (
                            <div className="rounded-xl border border-gold/30 bg-gold/5 p-4">
                              <p className="text-xs text-gray-600">Vehicle selected for your group</p>
                              <p className="font-semibold text-gray-900">{vehicleLabels[pricing.vehicleType || formData.vehicleType]}</p>
                              <p className="text-xs text-gray-600 mt-1">Ordinary checked luggage is included.</p>
                            </div>
                          )}

                          <div className="text-center py-6">
                            <p className="text-gray-600 mb-2">Your Quote</p>
                            <span className="text-5xl font-bold text-gold">${finalTotal.toFixed(2)}</span>
                            <p className="text-gray-500 text-sm mt-2">NZD - Fixed Price, No Hidden Fees</p>
                          </div>

                          {/* Price Breakdown */}
                          <div className="bg-gray-50 rounded-lg p-4 space-y-2 text-sm">
                            <div className="flex justify-between">
                              <span className="text-gray-600">Trip fare</span>
                              <span className="font-medium">
                                ${(pricing.subtotal - (pricing.nightSurcharge || 0)).toFixed(2)}
                              </span>
                            </div>
                            {pricing.nightSurcharge > 0 && (
                              <div className="flex justify-between text-gray-600">
                                <span>Night surcharge (11pm–6am)</span>
                                <span className="font-medium">${pricing.nightSurcharge.toFixed(2)}</span>
                              </div>
                            )}
                            {pricing.stripeFee > 0 && (
                              <div className="flex justify-between text-gray-500">
                                <span>Card processing fee</span>
                                <span>${pricing.stripeFee.toFixed(2)}</span>
                              </div>
                            )}
                            <div className="flex justify-between border-t pt-2 font-semibold">
                              <span>Total</span>
                              <span className="text-gold">${finalTotal.toFixed(2)}</span>
                            </div>
                          </div>

                          <div className="bg-gray-50 rounded-lg p-4 text-center">
                            <p className="text-sm text-gray-600">
                              {formData.passengers} passenger{parseInt(formData.passengers) > 1 ? 's' : ''} · {vehicleLabels[pricing.vehicleType || formData.vehicleType]}
                              {(formData.returnDate && formData.returnTime) && ' · Return trip (both ways included)'}
                            </p>
                          </div>

                          {/* Route summary */}
                          {formData.pickupAddress && formData.dropoffAddress && (
                            <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 space-y-2" data-testid="route-map-container">
                              <p className="text-sm font-medium text-gray-700">Your route</p>
                              <p className="text-sm text-gray-600">Pickup: {formData.pickupAddress}</p>
                              <p className="text-sm text-gray-600">Drop-off: {formData.dropoffAddress}</p>
                            </div>
                          )}

                        </div>
                      ) : availabilityError ? (
                        <div className="text-center py-8 rounded-xl border border-red-200 bg-red-50 px-4">
                          <p className="font-semibold text-red-700">Not available</p>
                          <p className="text-sm text-red-600 mt-2">{availabilityError}</p>
                        </div>
                      ) : (
                        <div className="text-center py-8">
                          <MapPin className="w-12 h-12 mx-auto mb-3 text-gray-300" />
                          <p className="text-gray-500 mb-4">
                            {formData.pickupAddress && formData.dropoffAddress && !formData.serviceType
                              ? 'Choose a service type above to see your price'
                              : 'Enter addresses to see price estimate'}
                          </p>
                        </div>
                      )}

                      {showBookingDetails ? (
                        <>
                          {/* Secure Payment Info — card marks are inline SVG, never
                              hotlinked: the Wikimedia logos this used to load are
                              blocked, which left bare "VisaMastercard" alt text. */}
                          <div className="mt-6 p-4 bg-gray-50 rounded-xl border border-gray-200">
                            <div className="flex items-center gap-3 mb-2">
                              <ShieldCheck className="w-5 h-5 text-green-600" />
                              <span className="font-semibold text-gray-800">Secure Payment</span>
                            </div>
                            <p className="text-sm text-gray-600 mb-3">Pay securely with credit/debit card</p>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="flex items-center gap-1.5 bg-white border border-gray-200 rounded-md px-2.5 py-1.5">
                                <svg viewBox="0 0 24 24" className="w-7 h-4" role="img" aria-label="Visa" fill="#1A1F71">
                                  <path d="M9.5 4h5l3.5 8-3.5 8h-5l3.5-8z"/>
                                  <path d="M4 4h5l3.5 8L9 20H4l3.5-8z" fill="#FF5F00"/>
                                </svg>
                                <span className="text-xs font-medium text-gray-700">Visa</span>
                              </span>
                              <span className="flex items-center gap-1.5 bg-white border border-gray-200 rounded-md px-2.5 py-1.5">
                                <svg viewBox="0 0 24 24" className="w-7 h-4" role="img" aria-label="Mastercard">
                                  <circle cx="9" cy="12" r="7" fill="#EB001B"/>
                                  <circle cx="15" cy="12" r="7" fill="#F79E1B"/>
                                  <path d="M12 6.5a7 7 0 000 11 7 7 0 000-11z" fill="#FF5F00"/>
                                </svg>
                                <span className="text-xs font-medium text-gray-700">Mastercard</span>
                              </span>
                              <span className="flex items-center gap-1 text-xs text-gray-400 ml-1">
                                <Lock className="w-3 h-3" />
                                Powered by Stripe
                              </span>
                            </div>
                          </div>

                          {/* Cancellation terms are shown only after the customer accepts the quote. */}
                          <div className="mt-6 bg-gray-50 border border-gray-200 rounded-lg p-4 text-xs text-gray-700">
                            <p className="font-semibold text-gray-900 mb-2">Cancellation policy — please read before booking</p>
                            <ul className="space-y-1">
                              <li>• <strong>24 hours or more:</strong> full refund of the fare</li>
                              <li>• <strong>4–24 hours:</strong> 25% of the fare refunded</li>
                              <li>• <strong>Under 4 hours or no-show:</strong> no refund</li>
                              <li>• Payment processing fees are non-refundable on cancellation.</li>
                              <li>• Free changes with 12+ hours' notice. Flight delays are covered when you give us your flight number.</li>
                            </ul>
                            <label className="flex items-start gap-2 mt-3 cursor-pointer">
                              <input
                                type="checkbox"
                                required
                                checked={formData.acceptedTerms}
                                onChange={(e) => setFormData(prev => ({ ...prev, acceptedTerms: e.target.checked }))}
                                className="w-4 h-4 mt-0.5 text-gold border-gray-300 rounded focus:ring-gold"
                              />
                              <span>
                                I have read and accept the{' '}
                                <Link to="/terms-and-conditions" target="_blank" className="underline font-semibold text-gray-900">
                                  Terms &amp; Conditions
                                </Link>{' '}
                                and the cancellation policy above.
                              </span>
                            </label>
                          </div>

                          <Button
                            type="submit"
                            className="w-full mt-4 bg-gold hover:bg-gold/90 text-black font-semibold py-6 text-lg transition-colors duration-200"
                            disabled={pricing.calculating || pricing.totalPrice === 0 || isProcessingPayment || !formData.acceptedTerms}
                          >
                            {isProcessingPayment ? 'Processing...' : 'Book Now'}
                          </Button>
                        </>
                      ) : pricing.totalPrice > 0 && !otherAirportError ? (
                        <div className="mt-6 space-y-3">
                          <p className="text-sm text-center text-gray-600">Happy with your quote? Continue to enter passenger and flight details.</p>
                          <Button type="button" onClick={revealBookingDetails} disabled={hasInsufficientNotice} className="w-full bg-gold hover:bg-gold/90 text-black font-semibold py-6 text-lg transition-colors duration-200 disabled:opacity-50 disabled:cursor-not-allowed">
                            Continue to Booking
                          </Button>
                          <p className="text-xs text-center text-gray-500">
                            If online booking is unsuccessful, please <Link to="/contact" className="font-semibold text-blue-700 hover:underline">send a booking enquiry</Link> with your trip details.
                          </p>
                        </div>
                      ) : null}
                    </CardContent>
                  </Card>
                </div>
              </div>
            </form>
          </div>
        </div>
      </section>
    </div>
  );
};

export default BookNow;
