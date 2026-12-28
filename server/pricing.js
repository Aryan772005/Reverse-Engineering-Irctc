'use strict';

const CLASS_META = {
  '1A': { label: 'AC First Class (1A)', short: '1A', isAC: true, maxRac: 0, order: 1 },
  'EC': { label: 'Exec. Chair Car (EC)', short: 'EC', isAC: true, maxRac: 0, order: 2 },
  '2A': { label: 'AC 2 Tier (2A)', short: '2A', isAC: true, maxRac: 8, order: 3 },
  '3A': { label: 'AC 3 Tier (3A)', short: '3A', isAC: true, maxRac: 16, order: 4 },
  '3E': { label: 'AC 3 Economy (3E)', short: '3E', isAC: true, maxRac: 12, order: 5 },
  'CC': { label: 'AC Chair car (CC)', short: 'CC', isAC: true, maxRac: 0, order: 6 },
  'SL': { label: 'Sleeper (SL)', short: 'SL', isAC: false, maxRac: 24, order: 7 },
  '2S': { label: 'Second Sitting (2S)', short: '2S', isAC: false, maxRac: 0, order: 8 },
};

const QUOTA_META = {
  GN: { code: 'GN', label: 'GENERAL', mult: 1.0, tatkalRate: 0 },
  LD: { code: 'LD', label: 'LADIES', mult: 1.0, tatkalRate: 0 },
  SS: { code: 'SS', label: 'LOWER BERTH/SR.CITIZEN', mult: 1.0, tatkalRate: 0 },
  HP: { code: 'HP', label: 'PERSON WITH DISABILITY', mult: 0.75, tatkalRate: 0 },
  TQ: { code: 'TQ', label: 'TATKAL', mult: 1.0, tatkalRate: 0.30 },
  PT: { code: 'PT', label: 'PREMIUM TATKAL', mult: 1.0, tatkalRate: 0.55 },
};

function roundTo5(val) {
  return Math.max(5, Math.round(val / 5) * 5);
}

/**
 * Compute per-passenger & total fare breakdown for a segment.
 */
function calculateFare({
  trainClass,
  distanceKm,
  quota = 'GN',
  passengers = [{ age: 30, food_pref: 'VEG' }],
  travelInsurance = true,
  cateringIncluded = false,
}) {
  const cls = CLASS_META[trainClass.class_code] || { isAC: false };
  const qMeta = QUOTA_META[quota] || QUOTA_META.GN;
  const dist = Math.max(50, Number(distanceKm) || 50);

  const rawBase = Math.max(trainClass.min_fare, dist * trainClass.base_rate_per_km);
  const perBase = roundTo5(rawBase);
  const perReservation = trainClass.reservation_charge;
  const perSuperfast = trainClass.superfast_charge;

  let perTatkal = 0;
  if (qMeta.tatkalRate > 0) {
    perTatkal = roundTo5(Math.min(Math.max(100, perBase * qMeta.tatkalRate), cls.isAC ? 500 : 200));
  }

  let perConcession = 0;
  const passengerCount = Math.max(1, passengers.length);

  let baseTotal = 0;
  let reservationTotal = 0;
  let superfastTotal = 0;
  let tatkalTotal = 0;
  let cateringTotal = 0;
  let concessionTotal = 0;
  const perPassengerFares = [];

  for (const p of passengers) {
    const age = Number(p.age) || 30;
    const isChildHalf = age >= 5 && age <= 11;
    const isInfant = age < 5;
    const base = isInfant ? 0 : (isChildHalf ? roundTo5(perBase * 0.5) : perBase);
    const res = isInfant ? 0 : perReservation;
    const sf = isInfant ? 0 : perSuperfast;
    const tq = isInfant ? 0 : perTatkal;
    const cat = isInfant || !cateringIncluded || p.food_pref === 'NO_FOOD'
      ? 0
      : (trainClass.catering_charge || 0);
    const conc = quota === 'HP' ? roundTo5(base * 0.25) : 0;

    baseTotal += base;
    reservationTotal += res;
    superfastTotal += sf;
    tatkalTotal += tq;
    cateringTotal += cat;
    concessionTotal += conc;

    const sub = base - conc + res + sf + tq + cat;
    const gst = cls.isAC ? Math.round((base - conc + res + sf + tq) * 0.05) : 0;
    perPassengerFares.push(sub + gst);
  }

  const taxableSubtotal = baseTotal - concessionTotal + reservationTotal + superfastTotal + tatkalTotal;
  const gstTotal = cls.isAC ? Math.round(taxableSubtotal * 0.05) : 0;
  const insuranceTotal = travelInsurance ? Number((passengerCount * 0.45).toFixed(2)) : 0;
  const convenienceFeeBase = cls.isAC ? 30 : 15;
  const convenienceFeeGst = Number((convenienceFeeBase * 0.18).toFixed(2));
  const convenienceFeeTotal = Number((convenienceFeeBase + convenienceFeeGst).toFixed(2));

  const ticketFare = taxableSubtotal + cateringTotal + gstTotal;
  const grandTotal = Number((ticketFare + insuranceTotal + convenienceFeeTotal).toFixed(2));

  return {
    distanceKm: dist,
    classCode: trainClass.class_code,
    quota,
    passengerCount,
    perAdultFare: perBase + perReservation + perSuperfast + perTatkal + (cateringIncluded ? (trainClass.catering_charge || 0) : 0) + (cls.isAC ? Math.round((perBase + perReservation + perSuperfast + perTatkal) * 0.05) : 0),
    baseFare: baseTotal,
    reservationCharge: reservationTotal,
    superfastCharge: superfastTotal,
    tatkalCharge: tatkalTotal,
    cateringCharge: cateringTotal,
    concessionDiscount: concessionTotal,
    gst: gstTotal,
    ticketFare,
    travelInsurance: insuranceTotal,
    convenienceFee: convenienceFeeTotal,
    grandTotal,
    perPassengerFares,
  };
}

/**
 * Compute cancellation fee and refund amount per cancelled passenger.
 */
function calculateRefund({ classCode, quota, status, passengerFare, hoursBeforeDeparture }) {
  if (quota === 'TQ' || quota === 'PT') {
    // Confirmed Tatkal is non-refundable in IRCTC rules; WL/RAC gets flat clerkage refund
    if (status.startsWith('CNF')) return { cancellationFee: passengerFare, refundAmount: 0 };
  }
  if (status.startsWith('WL') || status.startsWith('RAC')) {
    const clerkage = 60;
    const fee = Math.min(passengerFare, clerkage);
    return { cancellationFee: fee, refundAmount: Math.max(0, Math.round(passengerFare - fee)) };
  }
  // Confirmed tickets: standard slab
  const flatFeeMap = { '1A': 240, 'EC': 240, '2A': 200, '3A': 180, '3E': 180, 'CC': 180, 'SL': 120, '2S': 60 };
  const flat = flatFeeMap[classCode] || 120;
  let fee = flat;
  if (hoursBeforeDeparture < 4) {
    fee = passengerFare;
  } else if (hoursBeforeDeparture < 12) {
    fee = Math.max(flat, Math.round(passengerFare * 0.5));
  } else if (hoursBeforeDeparture < 48) {
    fee = Math.max(flat, Math.round(passengerFare * 0.25));
  }
  fee = Math.min(passengerFare, fee);
  return { cancellationFee: fee, refundAmount: Math.max(0, Math.round(passengerFare - fee)) };
}

function getAvailabilityDisplay(inv) {
  if (!inv) {
    return { status: 'NOT AVAILABLE', code: 'NA', count: 0, bucket: 'na', probability: 0 };
  }
  if (inv.available_seats > 0) {
    const padded = String(inv.available_seats).padStart(4, '0');
    return {
      status: `AVAILABLE-${padded}`,
      code: 'AVL',
      count: inv.available_seats,
      bucket: 'available',
      probability: 100,
    };
  }
  if (inv.rac_count > 0) {
    const prob = Math.max(78, 96 - inv.rac_count * 2);
    return {
      status: `RAC ${inv.rac_count}/RAC ${inv.rac_count}`,
      code: 'RAC',
      count: inv.rac_count,
      bucket: 'rac',
      probability: prob,
    };
  }
  const wl = Math.max(1, inv.wl_count);
  const prob = Math.max(18, Math.min(89, Math.round(92 - wl * 3.2)));
  return {
    status: `WL ${wl}`,
    code: 'WL',
    count: wl,
    bucket: 'waitlist',
    probability: prob,
  };
}

module.exports = {
  CLASS_META,
  QUOTA_META,
  calculateFare,
  calculateRefund,
  getAvailabilityDisplay,
};
