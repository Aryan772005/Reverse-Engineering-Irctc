'use strict';

/**
 * Tarianis Demo Railway — Global Rail UX Feature Suite
 * Interactive patterns inspired by:
 *  - Japan SmartEX (Interactive Coach & Seat Map Picker)
 *  - Germany DB Navigator (Coach Composition Bar, Komfort Check-In, Best-Price Matrix)
 *  - UK Trainline / LNER (SplitSave Estimator, Crowding Meter, Delay Repay)
 *  - Switzerland SBB (Multimodal Last-Mile Connections, CO2 Savings vs Flight/Car)
 *  - China 12306 (Seat Letter Preference Grid, Waitlist Auto-Queue)
 *  - India Style (Live Station Departure Board, Fare/Refund Calculator, e-Catering)
 */
window.GLOBAL_RAIL = (() => {
  const CURRENCIES = {
    INR: { symbol: '₹', rate: 1, label: 'INR (₹)' },
    USD: { symbol: '$', rate: 0.0119, label: 'USD ($)' },
    EUR: { symbol: '€', rate: 0.011, label: 'EUR (€)' },
    GBP: { symbol: '£', rate: 0.0094, label: 'GBP (£)' },
    JPY: { symbol: '¥', rate: 1.84, label: 'JPY (¥)' },
  };

  let activeCurrency = 'INR';

  const setCurrency = (code) => {
    if (CURRENCIES[code]) activeCurrency = code;
  };
  const getCurrency = () => activeCurrency;

  const formatMoney = (inrAmount) => {
    const c = CURRENCIES[activeCurrency] || CURRENCIES.INR;
    const val = (Number(inrAmount) || 0) * c.rate;
    if (activeCurrency === 'JPY') return `${c.symbol}${Math.round(val).toLocaleString('en-US')}`;
    if (activeCurrency === 'INR') {
      return `${c.symbol}${val.toLocaleString('en-IN', { minimumFractionDigits: val % 1 === 0 ? 0 : 2, maximumFractionDigits: 2 })}`;
    }
    return `${c.symbol}${val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  };

  // Deterministic pseudo-random helper
  const detHash = (str) => {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0) / 4294967296;
  };

  // SBB-inspired CO2 comparison (grams per passenger-km)
  const calcCarbon = (distanceKm) => {
    const d = Math.max(50, Number(distanceKm) || 100);
    const railKg = Number((d * 0.029).toFixed(1));
    const carKg = Number((d * 0.171).toFixed(1));
    const flightKg = Number((d * 0.255).toFixed(1));
    const savedVsFlight = Number((flightKg - railKg).toFixed(1));
    const pctVsFlight = Math.round((savedVsFlight / flightKg) * 100);
    return { railKg, carKg, flightKg, savedVsFlight, pctVsFlight };
  };

  // Trainline-inspired crowding indicator (0..100%)
  const getCrowding = (trainNumber, classObj) => {
    const av = classObj?.availability;
    if (!av) return { label: 'Moderate', pct: 60, cls: 'med' };
    if (av.bucket === 'waitlist') return { label: 'Very Busy', pct: 95, cls: 'high' };
    if (av.bucket === 'rac') return { label: 'High Demand', pct: 84, cls: 'high' };
    const r = detHash(`${trainNumber}:${classObj.classCode}:crowd`);
    const pct = Math.max(18, Math.min(72, Math.round(75 - Math.min(av.count, 100) * 0.55 + r * 12)));
    if (pct < 42) return { label: 'Quiet / Low', pct, cls: 'low' };
    return { label: 'Moderate', pct, cls: 'med' };
  };

  // DB Navigator-inspired coach sequence bar (Wagenstandsanzeiger)
  const buildCoachComposition = (train) => {
    const coaches = [{ code: 'LOCO', type: 'loco', label: 'WAP-7' }, { code: 'EOG', type: 'util', label: 'Power' }];
    const hasPantry = Boolean(train.pantry);
    const list = train.classes || [];
    let addedPantry = false;

    for (const c of list) {
      const count = Math.min(c.coaches || 2, 4); // compact visual representation
      for (let i = 1; i <= count; i++) {
        const typeMap = { '1A': 'first', EC: 'first', '2A': 'ac2', '3A': 'ac3', '3E': 'ac3', CC: 'cc', SL: 'sl', '2S': 'gen' };
        coaches.push({
          code: `${c.coachPrefix || c.classCode[0]}${i}`,
          type: typeMap[c.classCode] || 'sl',
          label: c.classCode,
          quiet: c.classCode === '1A' || c.classCode === 'EC' || (c.classCode === 'CC' && i === 1),
        });
      }
      if (hasPantry && !addedPantry && ['3A', 'CC', '2A'].includes(c.classCode)) {
        coaches.push({ code: 'PC', type: 'pantry', label: 'Dining' });
        addedPantry = true;
      }
    }
    coaches.push({ code: 'SLR', type: 'util', label: 'Luggage' });
    return coaches;
  };

  const renderCoachCompositionHTML = (train, esc) => {
    const seq = buildCoachComposition(train);
    return `
      <div class="coach-comp-wrap">
        <div class="coach-comp-head">
          <span><strong>Coach Position</strong> <span class="badge-global">DB Style</span></span>
          <span class="muted" style="font-size:.7rem;">← Engine Direction • PF ${esc(train.from?.platform || '1')} • Quiet Zones marked [Q]</span>
        </div>
        <div class="coach-comp-rail">
          ${seq.map((co) => `
            <div class="comp-car ${co.type}" title="${esc(co.code)} (${esc(co.label)})${co.quiet ? ' — Quiet Zone' : ''}">
              <span class="comp-code">${esc(co.code)}</span>
              <span class="comp-lbl">${esc(co.label)}${co.quiet ? ' [Q]' : ''}</span>
            </div>
          `).join('')}
        </div>
      </div>
    `;
  };

  // UK Trainline-inspired SplitSave hint (simulated savings estimate for long routes)
  const calcSplitSave = (train, clsObj) => {
    if (!train || !clsObj || train.distanceKm < 450) return null;
    const h = detHash(`split:${train.number}:${clsObj.classCode}`);
    if (h < 0.32) return null; // Not every train qualifies
    const saving = Math.round((clsObj.fare * (0.06 + (h - 0.32) * 0.14)) / 10) * 10;
    if (saving < 40) return null;
    const hub = train.boardingOptions?.[Math.floor((train.boardingOptions.length || 1) / 2)];
    const splitAt = hub && hub.code !== train.from.code ? hub.code : 'intermediate junction';
    return { saving, splitAt };
  };

  // SBB-inspired multimodal first/last-mile connections
  const STATION_LINKS = {
    NDLS: { metro: 'Airport Express / Yellow Line (2 min walk)', cab: '12–25 min to Connaught / South Delhi', bus: 'ISBT Kashmere Gate 14 min', wifi: true },
    NZM: { metro: 'Pink Line Sarai Kale Khan (3 min)', cab: '15–30 min to Noida / Central Delhi', bus: 'Sarai Kale Khan ISBT 5 min', wifi: true },
    MMCT: { metro: 'Aqua Line / Western Sub. (4 min)', cab: '15–35 min to BKC / Airport', bus: 'BEST Hub outside PF 1', wifi: true },
    CSMT: { metro: 'Harbour / Central Line (1 min)', cab: '10–25 min to Colaba / Nariman Point', bus: 'BEST Terminus 2 min', wifi: true },
    HWH: { metro: 'Green Line Underwater Metro (2 min)', cab: '18–40 min to Park St / Salt Lake', bus: 'Howrah Ferry Ghat 5 min', wifi: true },
    MAS: { metro: 'Blue/Green Line Central Metro (1 min)', cab: '20–45 min to Airport / T. Nagar', bus: 'MTC Hub adjacent', wifi: true },
    SBC: { metro: 'Purple Line Majestic (2 min)', cab: '25–55 min to Indiranagar / Airport', bus: 'Kempegowda Bus Stn 3 min', wifi: true },
    BSB: { metro: 'E-Rickshaw / EV Shuttle (2 min)', cab: '10–20 min to Kashi Vishwanath / Ghats', bus: 'Cantt Bus Stand 4 min', wifi: true },
    JP: { metro: 'Pink Line Jaipur Metro (5 min)', cab: '15–25 min to Hawa Mahal / Airport', bus: 'Sindhi Camp 6 min', wifi: true },
    ADI: { metro: 'Blue/Red Line (8 min)', cab: '15–30 min to SG Hwy / Airport', bus: 'BRTS Stop 3 min', wifi: true },
    PUNE: { metro: 'Aqua Line Pune Metro (2 min)', cab: '15–30 min to Hinjewadi / Airport', bus: 'MSRTC Stand 2 min', wifi: true },
    BPL: { metro: 'EV Cab / Feeder Shuttle (3 min)', cab: '12–25 min to MP Nagar / New Market', bus: 'Nadra Bus Stand 4 min', wifi: true },
  };

  const getStationLinks = (code) => STATION_LINKS[code] || {
    metro: 'Local Feeder / E-Auto Stand (2–5 min)',
    cab: 'App Cab Pickup Zone at Main Gate',
    bus: 'City Bus Terminal within 500 m',
    wifi: true,
  };

  // Japan SmartEX + LNER inspired Interactive Coach Seat Map
  const generateCoachSeatMap = (coachPrefix = 'B', coachNum = 1, classCode = '3A', seedStr = '12952') => {
    const isChair = ['CC', 'EC', '2S'].includes(classCode);
    const totalSeats = isChair ? 40 : (classCode === '1A' ? 18 : 32);
    const cols = isChair ? (classCode === 'EC' ? 4 : 5) : 4;
    const seats = [];
    for (let i = 1; i <= totalSeats; i++) {
      const r = detHash(`${seedStr}:${coachPrefix}${coachNum}:${i}`);
      const occupied = r < 0.42;
      let label = 'LB';
      if (isChair) {
        const mod = (i - 1) % cols;
        label = (mod === 0 || mod === cols - 1) ? 'WS' : (mod === 1 && cols === 5 ? 'MS' : 'AS');
      } else if (classCode === '1A') {
        label = i % 2 === 1 ? 'LB' : 'UB';
      } else {
        label = ['LB', 'MB', 'UB', 'SL', 'SU', 'LB', 'MB', 'UB'][(i - 1) % 8];
      }
      const attrs = [];
      if (label === 'WS' || label === 'SL') attrs.push('Power');
      if (i <= cols) attrs.push('Luggage');
      if (coachNum === 1 && i <= 8) attrs.push('Quiet');
      if (isChair && i % 8 < 4) attrs.push('Table');
      seats.push({ no: i, label, occupied, attrs, facing: i <= totalSeats / 2 ? 'FWD' : 'BWD' });
    }
    return { coach: `${coachPrefix}${coachNum}`, isChair, cols, seats };
  };

  // Curated onboard e-Catering catalog
  const CATERING_MENU = [
    { id: 'thali_veg', name: 'Maharaja Veg Thali', price: 240, type: 'VEG', desc: 'Paneer butter masala, dal makhani, jeera rice, 2 rotis, gulab jamun' },
    { id: 'biryani_veg', name: 'Hyderabadi Veg Dum Biryani', price: 195, type: 'VEG', desc: 'Aromatic basmati biryani with raita & mirchi salan' },
    { id: 'biryani_chk', name: 'Chicken Dum Biryani Combo', price: 265, type: 'NON_VEG', desc: 'Spiced chicken biryani with boiled egg, raita & brownie' },
    { id: 'south_combo', name: 'South Indian Breakfast Box', price: 145, type: 'VEG', desc: '2 Idli, 1 Vada, Pongal, sambar & coconut chutney' },
    { id: 'bento_jp', name: 'Shinkansen Style Bento Box', price: 320, type: 'VEG', desc: 'Inspired by SmartEX Ekiben: teriyaki tofu, sushi rice, edamame' },
    { id: 'coffee_box', name: 'Filter Coffee + Samosa Duo', price: 95, type: 'VEG', desc: 'Hot South Indian filter coffee with 2 crispy samosas' },
  ];

  // Simulated Live Train Running Status
  const buildLiveStatus = (train, stops) => {
    const nowMin = new Date().getHours() * 60 + new Date().getMinutes();
    const delayMin = Math.round(detHash(`delay:${train.number}:${new Date().toDateString()}`) * 24) - 4;
    const clampedDelay = Math.max(0, delayMin);
    const total = stops.length;
    const frac = ((nowMin + Number(train.number) * 13) % 100) / 100;
    const curIdx = Math.min(total - 2, Math.max(0, Math.floor(frac * (total - 1))));
    const speedKmph = Math.round((train.avg_speed_kmph || 75) * (0.9 + detHash(`spd:${train.number}:${nowMin}`) * 0.35));
    return {
      train,
      stops,
      delayMin: clampedDelay,
      statusText: clampedDelay === 0 ? 'ON TIME' : (clampedDelay <= 10 ? `RIGHT TIME (+${clampedDelay} min)` : `DELAYED BY ${clampedDelay} MIN`),
      currentIdx: curIdx,
      progressPct: Math.min(96, Math.max(6, Math.round(((curIdx + 0.5) / Math.max(1, total - 1)) * 100))),
      speedKmph,
      lastStation: stops[curIdx],
      nextStation: stops[curIdx + 1],
      updatedAt: new Date().toLocaleTimeString('en-IN', { hour12: false }),
    };
  };

  // Delay Repay calculator (UK LNER inspired)
  const calcDelayRepay = (ticketFare, delayMinutes) => {
    const fare = Number(ticketFare) || 0;
    const d = Number(delayMinutes) || 0;
    if (d < 15) return { pct: 0, refund: 0, note: 'Under 15 mins: No delay compensation eligible.' };
    if (d < 30) return { pct: 25, refund: Math.round(fare * 0.25), note: '15–29 mins delay: 25% simulated refund credit (LNER rule).' };
    if (d < 60) return { pct: 50, refund: Math.round(fare * 0.5), note: '30–59 mins delay: 50% simulated refund credit.' };
    if (d < 120) return { pct: 100, refund: Math.round(fare), note: '60–119 mins delay: 100% single-journey credit.' };
    return { pct: 100, refund: Math.round(fare), note: '120+ mins delay: Full ticket refund + ₹250 meal voucher (demo).' };
  };

  return {
    CURRENCIES,
    setCurrency,
    getCurrency,
    formatMoney,
    calcCarbon,
    getCrowding,
    buildCoachComposition,
    renderCoachCompositionHTML,
    calcSplitSave,
    getStationLinks,
    generateCoachSeatMap,
    CATERING_MENU,
    buildLiveStatus,
    calcDelayRepay,
    detHash,
  };
})();
