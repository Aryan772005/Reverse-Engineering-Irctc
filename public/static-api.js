'use strict';

/**
 * Browser-side API adapter for static hosting (e.g. Cloudflare Pages).
 * Automatically used only when no live Node.js /api/* server responds with JSON.
 * Persists demo inventory, users, master passengers, and bookings in localStorage.
 */
(() => {
  const STORE_KEY = 'tarianis_demo_railway_store_v1';
  const SESSION_KEY = 'tarianis_demo_railway_session_v1';

  const seed = () => window.RC_SEED || { CLASS_META: {}, QUOTA_META: {}, stations: [], trains: [], alerts: [] };

  const roundTo5 = (val) => Math.max(5, Math.round(val / 5) * 5);

  const detRand = (str) => {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0) / 4294967296;
  };

  const todayISO = (offset = 0) => {
    const d = new Date();
    d.setHours(12, 0, 0, 0);
    d.setDate(d.getDate() + offset);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };

  const addDays = (dateStr, days) => {
    const d = new Date(`${dateStr}T12:00:00`);
    d.setDate(d.getDate() + days);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };

  const isoDow = (dateStr) => {
    const day = new Date(`${dateStr}T12:00:00`).getDay();
    return day === 0 ? 7 : day;
  };

  const parseTimeMin = (hhmm) => {
    if (!hhmm || !hhmm.includes(':')) return 0;
    const [h, m] = hhmm.split(':').map(Number);
    return (h || 0) * 60 + (m || 0);
  };

  const fmtDuration = (min) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

  const timeBucket = (hhmm) => {
    const m = parseTimeMin(hhmm);
    if (m < 360) return '00-06';
    if (m < 720) return '06-12';
    if (m < 1080) return '12-18';
    return '18-24';
  };

  const isValidDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && !Number.isNaN(Date.parse(`${s}T12:00:00`));

  // Deterministic lightweight hash for browser-only demo auth (not real security)
  const demoPassHash = (pass, salt) => {
    let h = 2166136261;
    const str = `${salt}:${pass}`;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(16).padStart(8, '0');
  };

  const calcFare = ({ trainClass, distanceKm, quota = 'GN', passengers = [{ age: 30, food_pref: 'VEG' }], travelInsurance = true, cateringIncluded = false }) => {
    const { CLASS_META, QUOTA_META } = seed();
    const cls = CLASS_META[trainClass.class_code] || { isAC: false };
    const qMeta = QUOTA_META[quota] || QUOTA_META.GN;
    const dist = Math.max(50, Number(distanceKm) || 50);

    const perBase = roundTo5(Math.max(trainClass.min_fare, dist * trainClass.base_rate_per_km));
    const perRes = trainClass.reservation_charge;
    const perSf = trainClass.superfast_charge;
    const perTq = qMeta.tatkalRate > 0 ? roundTo5(Math.min(Math.max(100, perBase * qMeta.tatkalRate), cls.isAC ? 500 : 200)) : 0;

    let baseTotal = 0, resTotal = 0, sfTotal = 0, tqTotal = 0, catTotal = 0, concTotal = 0;
    const perPassengerFares = [];

    for (const p of passengers) {
      const age = Number(p.age) || 30;
      const infant = age < 5;
      const child = age >= 5 && age <= 11;
      const base = infant ? 0 : (child ? roundTo5(perBase * 0.5) : perBase);
      const res = infant ? 0 : perRes;
      const sf = infant ? 0 : perSf;
      const tq = infant ? 0 : perTq;
      const cat = infant || !cateringIncluded || p.food_pref === 'NO_FOOD' ? 0 : (trainClass.catering_charge || 0);
      const conc = quota === 'HP' ? roundTo5(base * 0.25) : 0;

      baseTotal += base; resTotal += res; sfTotal += sf; tqTotal += tq; catTotal += cat; concTotal += conc;
      const sub = base - conc + res + sf + tq + cat;
      const gst = cls.isAC ? Math.round((base - conc + res + sf + tq) * 0.05) : 0;
      perPassengerFares.push(sub + gst);
    }

    const taxable = baseTotal - concTotal + resTotal + sfTotal + tqTotal;
    const gstTotal = cls.isAC ? Math.round(taxable * 0.05) : 0;
    const insuranceTotal = travelInsurance ? Number((Math.max(1, passengers.length) * 0.45).toFixed(2)) : 0;
    const convBase = cls.isAC ? 30 : 15;
    const convFee = Number((convBase + convBase * 0.18).toFixed(2));
    const ticketFare = taxable + catTotal + gstTotal;
    const grandTotal = Number((ticketFare + insuranceTotal + convFee).toFixed(2));

    return {
      distanceKm: dist,
      classCode: trainClass.class_code,
      quota,
      passengerCount: Math.max(1, passengers.length),
      perAdultFare: perBase + perRes + perSf + perTq + (cateringIncluded ? (trainClass.catering_charge || 0) : 0) + (cls.isAC ? Math.round((perBase + perRes + perSf + perTq) * 0.05) : 0),
      baseFare: baseTotal,
      reservationCharge: resTotal,
      superfastCharge: sfTotal,
      tatkalCharge: tqTotal,
      cateringCharge: catTotal,
      concessionDiscount: concTotal,
      gst: gstTotal,
      ticketFare,
      travelInsurance: insuranceTotal,
      convenienceFee: convFee,
      grandTotal,
      perPassengerFares,
    };
  };

  const calcRefund = ({ classCode, quota, status, passengerFare, hoursBeforeDeparture }) => {
    if ((quota === 'TQ' || quota === 'PT') && status.startsWith('CNF')) return { cancellationFee: passengerFare, refundAmount: 0 };
    if (status.startsWith('WL') || status.startsWith('RAC')) {
      const fee = Math.min(passengerFare, 60);
      return { cancellationFee: fee, refundAmount: Math.max(0, Math.round(passengerFare - fee)) };
    }
    const flatMap = { '1A': 240, 'EC': 240, '2A': 200, '3A': 180, '3E': 180, 'CC': 180, 'SL': 120, '2S': 60 };
    const flat = flatMap[classCode] || 120;
    let fee = flat;
    if (hoursBeforeDeparture < 4) fee = passengerFare;
    else if (hoursBeforeDeparture < 12) fee = Math.max(flat, Math.round(passengerFare * 0.5));
    else if (hoursBeforeDeparture < 48) fee = Math.max(flat, Math.round(passengerFare * 0.25));
    fee = Math.min(passengerFare, fee);
    return { cancellationFee: fee, refundAmount: Math.max(0, Math.round(passengerFare - fee)) };
  };

  const availDisplay = (inv) => {
    if (!inv) return { status: 'NOT AVAILABLE', code: 'NA', count: 0, bucket: 'na', probability: 0 };
    if (inv.available_seats > 0) return { status: `AVAILABLE-${String(inv.available_seats).padStart(4, '0')}`, code: 'AVL', count: inv.available_seats, bucket: 'available', probability: 100 };
    if (inv.rac_count > 0) return { status: `RAC ${inv.rac_count}/RAC ${inv.rac_count}`, code: 'RAC', count: inv.rac_count, bucket: 'rac', probability: Math.max(78, 96 - inv.rac_count * 2) };
    const wl = Math.max(1, inv.wl_count);
    return { status: `WL ${wl}`, code: 'WL', count: wl, bucket: 'waitlist', probability: Math.max(18, Math.min(89, Math.round(92 - wl * 3.2))) };
  };

  const assignBerthType = (classCode, berthNo, pref) => {
    if (['CC', 'EC', '2S'].includes(classCode)) {
      const m = berthNo % 5;
      return m === 1 || m === 0 ? 'WS' : (m === 3 ? 'MS' : 'AS');
    }
    if (classCode === '1A') return berthNo % 2 === 1 ? 'LB' : 'UB';
    if (classCode === '2A') return ['LB', 'UB', 'LB', 'UB', 'SL', 'SU'][(berthNo - 1) % 6];
    if (pref && ['LB', 'MB', 'UB', 'SL', 'SU'].includes(pref)) return pref;
    return ['LB', 'MB', 'UB', 'LB', 'MB', 'UB', 'SL', 'SU'][(berthNo - 1) % 8];
  };

  const findTrain = (num) => seed().trains.find((t) => t.number === num);
  const findStation = (code) => seed().stations.find((s) => s.code === code);

  const buildSegment = (train, fromCode, toCode, journeyDate) => {
    const stops = train.stops.map((st, idx) => {
      const info = findStation(st.station_code) || {};
      return { ...st, seq: idx + 1, station_name: info.name || st.station_code, city: info.city || '', state: info.state || '' };
    });
    const fi = stops.findIndex((s) => s.station_code === fromCode);
    const ti = stops.findIndex((s) => s.station_code === toCode);
    if (fi === -1 || ti === -1 || fi >= ti) return null;
    const fs = stops[fi], ts = stops[ti];
    const dayDiff = ts.day_num - fs.day_num;
    const durMin = dayDiff * 1440 + parseTimeMin(ts.arrival_time) - parseTimeMin(fs.departure_time);
    return {
      stops,
      fromStop: fs,
      toStop: ts,
      boardingOptions: stops.slice(fi, ti),
      distanceKm: ts.distance_km - fs.distance_km,
      dayDiff,
      durationMin: durMin,
      durationText: fmtDuration(durMin),
      arrivalDate: journeyDate ? addDays(journeyDate, dayDiff) : null,
    };
  };

  const loadStore = () => {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (raw) return JSON.parse(raw);
    } catch { /* ignore */ }

    const now = new Date().toISOString();
    const salt = 'demo_salt_v1';
    const initial = {
      nextUserId: 2,
      nextMpId: 4,
      nextPaxId: 10,
      inventory: {},
      users: [
        { id: 1, username: 'demo_user', email: 'demo@tarianis-railway.local', full_name: 'Aarav Sharma', phone: '9876543210', salt, pass_hash: demoPassHash('demo1234', salt), wallet_balance: 25000, created_at: now },
      ],
      masterPassengers: [
        { id: 1, user_id: 1, name: 'Aarav Sharma', age: 29, gender: 'M', berth_pref: 'LB', food_pref: 'VEG', created_at: now },
        { id: 2, user_id: 1, name: 'Priya Sharma', age: 27, gender: 'F', berth_pref: 'SL', food_pref: 'VEG', created_at: now },
        { id: 3, user_id: 1, name: 'Ramesh Sharma', age: 63, gender: 'M', berth_pref: 'LB', food_pref: 'VEG', created_at: now },
      ],
      bookings: [],
    };

    const mkSample = (pnr, tx, trainNum, from, to, offset, cls, quota, status, paxList) => {
      const tr = findTrain(trainNum);
      if (!tr) return;
      const seg = buildSegment(tr, from, to, todayISO(offset));
      const tc = tr.classes.find((c) => c.class_code === cls);
      if (!seg || !tc) return;
      const fare = calcFare({ trainClass: tc, distanceKm: seg.distanceKm, quota, passengers: paxList.map((p) => ({ age: p.age, food_pref: p.food })), travelInsurance: true, cateringIncluded: Boolean(tr.catering_included) });
      initial.bookings.push({
        pnr, transaction_id: tx, user_id: 1, train_number: trainNum, from_code: from, to_code: to, boarding_code: from,
        journey_date: todayISO(offset), arrival_date: seg.arrivalDate, class_code: cls, quota, status,
        total_fare: fare.grandTotal, fare_breakdown_json: JSON.stringify(fare),
        contact_email: 'demo@tarianis-railway.local', contact_phone: '9876543210', payment_method: 'Demo UPI',
        travel_insurance: 1, auto_upgrade: 0, refund_amount: 0, chart_status: 'CHART NOT PREPARED', created_at: now, cancelled_at: null,
        passengers: paxList.map((p, idx) => ({
          id: initial.nextPaxId++, pnr, seq: idx + 1, name: p.name, age: p.age, gender: p.gender,
          berth_pref: p.bp, food_pref: p.food, booking_status: p.bs, current_status: p.cs,
          coach: p.coach, berth_no: p.berthNo, berth_type: p.bt, fare: fare.perPassengerFares[idx] || 0, cancelled_at: null,
        })),
      });
    };

    mkSample('2849103852', 'TXN1000284910', '12952', 'NDLS', 'MMCT', 3, '3A', 'GN', 'CNF', [
      { name: 'Aarav Sharma', age: 29, gender: 'M', bp: 'LB', food: 'VEG', bs: 'CNF/B4/17/LB', cs: 'CNF/B4/17/LB', coach: 'B4', berthNo: 17, bt: 'LB' },
      { name: 'Priya Sharma', age: 27, gender: 'F', bp: 'SL', food: 'VEG', bs: 'CNF/B4/23/SL', cs: 'CNF/B4/23/SL', coach: 'B4', berthNo: 23, bt: 'SL' },
    ]);
    mkSample('4192837465', 'TXN1000419283', '22436', 'NDLS', 'BSB', 5, 'CC', 'GN', 'RAC', [
      { name: 'Ramesh Sharma', age: 63, gender: 'M', bp: 'WS', food: 'VEG', bs: 'RAC/7/0', cs: 'RAC/4/0', coach: 'C6', berthNo: null, bt: 'RAC' },
    ]);
    mkSample('6573829104', 'TXN1000657382', '12302', 'NDLS', 'HWH', 2, '2A', 'TQ', 'WL', [
      { name: 'Vikram Mehta', age: 34, gender: 'M', bp: 'UB', food: 'NON_VEG', bs: 'TQWL/9', cs: 'TQWL/5', coach: null, berthNo: null, bt: 'WL' },
    ]);

    saveStore(initial);
    return initial;
  };

  const saveStore = (store) => {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(store)); } catch { /* ignore quota */ }
  };

  const ensureInv = (store, trainNum, clsCode, date, quota) => {
    const key = `${trainNum}:${clsCode}:${date}:${quota}`;
    if (store.inventory[key]) return store.inventory[key];
    const r = detRand(key);
    const dayOffset = Math.max(0, Math.round((new Date(`${date}T12:00:00`) - new Date()) / 86400000));
    let avail = 0, rac = 0, wl = 0;
    if (quota === 'TQ' || quota === 'PT') {
      if (r < 0.55) avail = Math.floor(8 + r * 38);
      else if (r < 0.78) wl = Math.floor(3 + (r - 0.55) * 35);
      else avail = Math.floor(2 + r * 14);
    } else {
      const boost = Math.min(dayOffset * 3, 45);
      if (r < 0.68 || dayOffset > 6) avail = Math.floor(14 + r * 95 + boost);
      else if (r < 0.84 && ['SL', '3A', '3E', '2A'].includes(clsCode)) rac = Math.floor(2 + (r - 0.68) * 60);
      else wl = Math.floor(2 + (r - 0.75) * 65);
    }
    store.inventory[key] = { available_seats: avail, rac_count: rac, wl_count: wl };
    return store.inventory[key];
  };

  const publicUser = (u) => u ? { id: u.id, username: u.username, email: u.email, full_name: u.full_name, phone: u.phone, wallet_balance: u.wallet_balance, created_at: u.created_at } : null;

  const getCurrentUser = (store) => {
    const uid = Number(localStorage.getItem(SESSION_KEY) || 0);
    return store.users.find((u) => u.id === uid) || null;
  };

  const enrichBooking = (b) => {
    const { CLASS_META, QUOTA_META } = seed();
    const tr = findTrain(b.train_number);
    const seg = tr ? buildSegment(tr, b.from_code, b.to_code, b.journey_date) : null;
    const boardingStop = tr?.stops.find((s) => s.station_code === b.boarding_code);
    let fb = null;
    try { fb = JSON.parse(b.fare_breakdown_json); } catch { /* ignore */ }
    return {
      ...b,
      train: tr ? { number: tr.number, name: tr.name, type: tr.type, pantry: tr.pantry, catering_included: tr.catering_included } : null,
      fromStation: findStation(b.from_code),
      toStation: findStation(b.to_code),
      boardingStation: findStation(b.boarding_code),
      departureTime: seg ? seg.fromStop.departure_time : '--:--',
      arrivalTime: seg ? seg.toStop.arrival_time : '--:--',
      boardingTime: boardingStop ? boardingStop.departure_time : '--:--',
      distanceKm: seg ? seg.distanceKm : 0,
      durationText: seg ? seg.durationText : '00:00',
      classMeta: CLASS_META[b.class_code] || { label: b.class_code, short: b.class_code },
      quotaMeta: QUOTA_META[b.quota] || { code: b.quota, label: b.quota },
      fareBreakdown: fb,
      passengers: (b.passengers || []).map((p) => {
        let probability = p.current_status.startsWith('CNF') ? 100 : (p.current_status === 'CAN' ? 0 : 75);
        if (p.current_status.includes('WL')) {
          const wlNum = Number(p.current_status.split('/').pop()) || 5;
          probability = Math.max(18, Math.min(89, Math.round(92 - wlNum * 3.2)));
        } else if (p.current_status.startsWith('RAC')) {
          const racNum = Number(p.current_status.split('/')[1]) || 4;
          probability = Math.max(78, 96 - racNum * 2);
        }
        return { ...p, probability };
      }),
    };
  };

  async function request(pathWithQuery, opts = {}) {
    const method = (opts.method || 'GET').toUpperCase();
    const url = new URL(pathWithQuery, 'https://static.local');
    const pathname = url.pathname;
    const body = opts.body ? (typeof opts.body === 'string' ? JSON.parse(opts.body) : opts.body) : {};
    const store = loadStore();
    const { CLASS_META, QUOTA_META, stations, trains, alerts } = seed();
    const user = getCurrentUser(store);

    const fail = (status, msg) => {
      const e = new Error(msg);
      e.status = status;
      throw e;
    };

    if (method === 'GET' && pathname === '/api/health') return { ok: true, mode: 'static-browser', now: new Date().toISOString() };

    if (method === 'GET' && pathname === '/api/meta') {
      return {
        classes: CLASS_META,
        quotas: QUOTA_META,
        alerts: alerts.map((a, idx) => idx === 0
          ? { ...a, title: 'Tarianis Demo Railway — Cloud Demo Mode', message: 'Running on Cloudflare using your browser storage for simulated bookings, seat inventory, PNR status, and demo payments. Independent educational simulator.' }
          : a),
        popularRoutes: [
          { from: 'NDLS', to: 'MMCT', label: 'New Delhi → Mumbai Central' },
          { from: 'NDLS', to: 'HWH', label: 'New Delhi → Howrah' },
          { from: 'NDLS', to: 'BSB', label: 'New Delhi → Varanasi (Vande Bharat)' },
          { from: 'NDLS', to: 'BPL', label: 'New Delhi → Bhopal (Shatabdi)' },
          { from: 'NDLS', to: 'MAS', label: 'New Delhi → Chennai Central' },
          { from: 'NDLS', to: 'SBC', label: 'New Delhi → Bengaluru' },
          { from: 'MMCT', to: 'ADI', label: 'Mumbai → Ahmedabad' },
          { from: 'NDLS', to: 'PNBE', label: 'New Delhi → Patna' },
        ],
        samplePnrs: ['2849103852', '4192837465', '6573829104'],
        serverTime: new Date().toISOString(),
      };
    }

    if (method === 'GET' && pathname === '/api/stations') {
      const q = (url.searchParams.get('q') || '').trim().toUpperCase();
      const rows = !q ? stations : stations.filter((s) => s.code.includes(q) || s.name.toUpperCase().includes(q) || s.city.toUpperCase().includes(q) || s.state.toUpperCase().includes(q));
      return { stations: rows.slice(0, 40) };
    }

    if (method === 'GET' && pathname === '/api/trains') {
      const q = (url.searchParams.get('q') || '').trim().toUpperCase();
      const rows = trains
        .filter((t) => !q || t.number.includes(q) || t.name.toUpperCase().includes(q) || t.type.toUpperCase().includes(q))
        .map((t) => ({ number: t.number, name: t.name, type: t.type, run_days: t.run_days, origin: t.stops[0]?.station_code, destination: t.stops[t.stops.length - 1]?.station_code }));
      return { trains: rows };
    }

    const schedM = pathname.match(/^\/api\/trains\/(\d{4,6})\/schedule$/);
    if (method === 'GET' && schedM) {
      const tr = findTrain(schedM[1]);
      if (!tr) fail(404, `Train ${schedM[1]} not found.`);
      return {
        train: { number: tr.number, name: tr.name, type: tr.type, avg_speed_kmph: tr.avg_speed_kmph, runDaysList: tr.run_days.split(',').map(Number) },
        stops: tr.stops.map((st, i) => {
          const info = findStation(st.station_code) || {};
          return { ...st, seq: i + 1, station_name: info.name || st.station_code, city: info.city || '', state: info.state || '', zone: info.zone || '' };
        }),
        classes: [...tr.classes].sort((a, b) => (CLASS_META[a.class_code]?.order || 99) - (CLASS_META[b.class_code]?.order || 99)),
      };
    }

    if (method === 'GET' && pathname === '/api/trains/search') {
      const from = (url.searchParams.get('from') || '').trim().toUpperCase();
      const to = (url.searchParams.get('to') || '').trim().toUpperCase();
      const date = (url.searchParams.get('date') || '').trim();
      const travelClass = (url.searchParams.get('class') || 'ALL').trim().toUpperCase();
      const quota = (url.searchParams.get('quota') || 'GN').trim().toUpperCase();
      const flexible = url.searchParams.get('flexible') === '1';
      if (!from || !to) fail(400, 'Please select both From and To stations.');
      if (from === to) fail(400, 'Origin and Destination stations cannot be the same.');
      if (!isValidDate(date)) fail(400, 'Please select a valid journey date.');
      const fromSt = findStation(from), toSt = findStation(to);
      if (!fromSt || !toSt) fail(404, 'One or both station codes were not found.');

      const dow = isoDow(date);
      const effQuota = QUOTA_META[quota] ? quota : 'GN';
      const results = [];
      for (const tr of trains) {
        const seg = buildSegment(tr, from, to, date);
        if (!seg) continue;
        const runDays = tr.run_days.split(',').map(Number);
        const runsOnDate = runDays.includes(dow);
        if (!runsOnDate && !flexible) continue;
        const sortedCls = [...tr.classes].sort((a, b) => (CLASS_META[a.class_code]?.order || 99) - (CLASS_META[b.class_code]?.order || 99));
        const filteredCls = travelClass !== 'ALL' && CLASS_META[travelClass] ? sortedCls.filter((c) => c.class_code === travelClass) : sortedCls;
        if (!filteredCls.length) continue;
        results.push({
          number: tr.number, name: tr.name, type: tr.type, pantry: Boolean(tr.pantry), cateringIncluded: Boolean(tr.catering_included), avgSpeedKmph: tr.avg_speed_kmph,
          runDays, runsOnDate,
          from: { code: fromSt.code, name: fromSt.name, city: fromSt.city, departureTime: seg.fromStop.departure_time, platform: seg.fromStop.platform, date },
          to: { code: toSt.code, name: toSt.name, city: toSt.city, arrivalTime: seg.toStop.arrival_time, platform: seg.toStop.platform, date: seg.arrivalDate },
          dayDiff: seg.dayDiff, distanceKm: seg.distanceKm, durationMin: seg.durationMin, durationText: seg.durationText,
          departureBucket: timeBucket(seg.fromStop.departure_time), arrivalBucket: timeBucket(seg.toStop.arrival_time),
          boardingOptions: seg.boardingOptions.map((s) => ({ code: s.station_code, name: s.station_name, departureTime: s.departure_time, date: addDays(date, s.day_num - seg.fromStop.day_num) })),
          classes: filteredCls.map((tc) => {
            const inv = ensureInv(store, tr.number, tc.class_code, date, effQuota);
            const fare = calcFare({ trainClass: tc, distanceKm: seg.distanceKm, quota: effQuota, travelInsurance: false, cateringIncluded: Boolean(tr.catering_included) });
            return { classCode: tc.class_code, label: CLASS_META[tc.class_code]?.label || tc.class_code, coachPrefix: tc.coach_prefix, coaches: tc.coaches, fare: fare.perAdultFare, fareBreakdown: fare, availability: availDisplay(inv) };
          }),
        });
      }
      saveStore(store);
      results.sort((a, b) => a.from.departureTime.localeCompare(b.from.departureTime));
      return { query: { from, to, date, class: travelClass, quota: effQuota, flexible }, fromStation: fromSt, toStation: toSt, dayOfWeek: dow, count: results.length, trains: results };
    }

    if (method === 'GET' && pathname === '/api/availability') {
      const trainNum = url.searchParams.get('train') || '';
      const clsCode = (url.searchParams.get('class') || '').toUpperCase();
      const from = (url.searchParams.get('from') || '').toUpperCase();
      const to = (url.searchParams.get('to') || '').toUpperCase();
      const startDate = url.searchParams.get('date') || '';
      const quota = (url.searchParams.get('quota') || 'GN').toUpperCase();
      const days = Math.min(7, Math.max(1, Number(url.searchParams.get('days')) || 6));
      const tr = findTrain(trainNum);
      if (!tr) fail(404, 'Train not found.');
      const tc = tr.classes.find((c) => c.class_code === clsCode);
      if (!tc) fail(404, 'Class not found.');
      const seg = buildSegment(tr, from, to, startDate);
      const dist = seg ? seg.distanceKm : 500;
      const runDays = tr.run_days.split(',').map(Number);
      const effQuota = QUOTA_META[quota] ? quota : 'GN';
      const fare = calcFare({ trainClass: tc, distanceKm: dist, quota: effQuota, travelInsurance: false, cateringIncluded: Boolean(tr.catering_included) });
      const calendar = [];
      for (let i = 0; i < days; i++) {
        const dt = addDays(startDate, i);
        const runs = runDays.includes(isoDow(dt));
        calendar.push(runs
          ? { date: dt, runs: true, availability: availDisplay(ensureInv(store, trainNum, clsCode, dt, effQuota)), fare: fare.perAdultFare }
          : { date: dt, runs: false, availability: { status: 'NOT RUNNING', code: 'NR', count: 0, bucket: 'na', probability: 0 }, fare: fare.perAdultFare });
      }
      saveStore(store);
      return { trainNumber: trainNum, classCode: clsCode, quota: effQuota, distanceKm: dist, fare: fare.perAdultFare, fareBreakdown: fare, calendar };
    }

    if (method === 'GET' && pathname === '/api/charts/vacancy') {
      const tr = findTrain(url.searchParams.get('train') || '');
      const date = url.searchParams.get('date') || '';
      if (!tr || !isValidDate(date)) fail(400, 'Train and date are required.');
      const classes = tr.classes.map((tc) => {
        const inv = ensureInv(store, tr.number, tc.class_code, date, 'GN');
        let rem = inv.available_seats;
        const coaches = [];
        for (let i = 1; i <= tc.coaches; i++) {
          const take = Math.min(rem, Math.max(0, Math.floor((rem / (tc.coaches - i + 1)) + ((i * 7) % 3) - 1)));
          const vacant = i === tc.coaches ? Math.min(rem, tc.seats_per_coach) : Math.min(take, tc.seats_per_coach);
          rem = Math.max(0, rem - vacant);
          coaches.push({ coach: `${tc.coach_prefix}${i}`, capacity: tc.seats_per_coach, vacantBerths: vacant, sampleBerths: Array.from({ length: Math.min(vacant, 8) }, (_, idx) => `${(idx * 7 + i * 3) % tc.seats_per_coach + 1}`) });
        }
        return { classCode: tc.class_code, label: CLASS_META[tc.class_code]?.label || tc.class_code, totalVacant: inv.available_seats, coaches };
      });
      saveStore(store);
      return { train: { number: tr.number, name: tr.name, type: tr.type }, date, chartStatus: 'DEMO LIVE VACANCY ESTIMATE', classes };
    }

    if (method === 'POST' && pathname === '/api/fare/quote') {
      const tr = findTrain(body.trainNumber);
      if (!tr) fail(404, 'Train not found.');
      const tc = tr.classes.find((c) => c.class_code === body.classCode);
      if (!tc) fail(404, 'Class not found.');
      const seg = buildSegment(tr, body.from, body.to, null);
      if (!seg) fail(400, 'Invalid station segment.');
      return { fareBreakdown: calcFare({ trainClass: tc, distanceKm: seg.distanceKm, quota: body.quota || 'GN', passengers: body.passengers?.length ? body.passengers : [{ age: 30, food_pref: 'VEG' }], travelInsurance: Boolean(body.travelInsurance), cateringIncluded: Boolean(tr.catering_included) }) };
    }

    const pnrM = pathname.match(/^\/api\/pnr\/(\d{10})$/);
    if (method === 'GET' && pnrM) {
      const b = store.bookings.find((x) => x.pnr === pnrM[1]);
      if (!b) fail(404, `PNR ${pnrM[1]} not found in your browser demo store.`);
      return { booking: enrichBooking(b) };
    }

    if (method === 'GET' && pathname === '/api/auth/me') return { user: publicUser(user) };

    if (method === 'POST' && pathname === '/api/auth/login') {
      const ukey = String(body.username || '').trim().toLowerCase();
      const found = store.users.find((u) => u.username.toLowerCase() === ukey || u.email.toLowerCase() === ukey);
      if (!found || demoPassHash(body.password || '', found.salt) !== found.pass_hash) fail(401, 'Invalid username or password.');
      localStorage.setItem(SESSION_KEY, String(found.id));
      return { user: publicUser(found) };
    }

    if (method === 'POST' && pathname === '/api/auth/register') {
      const username = String(body.username || '').trim().toLowerCase();
      const email = String(body.email || '').trim().toLowerCase();
      const fullName = String(body.fullName || '').trim();
      const phone = String(body.phone || '').trim();
      const password = String(body.password || '');
      if (!/^[a-z0-9_]{3,24}$/.test(username)) fail(400, 'Username must be 3-24 characters (letters, numbers, underscore).');
      if (!email.includes('@')) fail(400, 'Valid email required.');
      if (fullName.length < 2) fail(400, 'Full name required.');
      if (!/^\d{10}$/.test(phone)) fail(400, 'Valid 10-digit mobile number required.');
      if (password.length < 6) fail(400, 'Password must be at least 6 characters.');
      if (store.users.some((u) => u.username === username || u.email === email)) fail(409, 'Username or email already registered.');
      const salt = Math.random().toString(36).slice(2, 10);
      const nu = { id: store.nextUserId++, username, email, full_name: fullName, phone, salt, pass_hash: demoPassHash(password, salt), wallet_balance: 25000, created_at: new Date().toISOString() };
      store.users.push(nu);
      saveStore(store);
      localStorage.setItem(SESSION_KEY, String(nu.id));
      return { user: publicUser(nu) };
    }

    if (method === 'POST' && pathname === '/api/auth/logout') {
      localStorage.removeItem(SESSION_KEY);
      return { ok: true };
    }

    if (!user) fail(401, 'Please sign in first.');

    if (method === 'GET' && pathname === '/api/master-passengers') {
      return { passengers: store.masterPassengers.filter((p) => p.user_id === user.id) };
    }
    if (method === 'POST' && pathname === '/api/master-passengers') {
      const name = String(body.name || '').trim();
      const age = Number(body.age);
      if (name.length < 2 || !Number.isInteger(age) || age < 1 || age > 120) fail(400, 'Valid passenger name and age required.');
      const mp = { id: store.nextMpId++, user_id: user.id, name, age, gender: ['M', 'F', 'T'].includes(body.gender) ? body.gender : 'M', berth_pref: body.berthPref || 'NP', food_pref: body.foodPref || 'VEG', created_at: new Date().toISOString() };
      store.masterPassengers.push(mp);
      saveStore(store);
      return { passenger: mp };
    }
    const delMpM = pathname.match(/^\/api\/master-passengers\/(\d+)$/);
    if (method === 'DELETE' && delMpM) {
      store.masterPassengers = store.masterPassengers.filter((p) => !(p.id === Number(delMpM[1]) && p.user_id === user.id));
      saveStore(store);
      return { ok: true };
    }

    if (method === 'GET' && pathname === '/api/bookings') {
      return { bookings: store.bookings.filter((b) => b.user_id === user.id).sort((a, b) => b.created_at.localeCompare(a.created_at)).map(enrichBooking) };
    }

    if (method === 'POST' && pathname === '/api/bookings') {
      const { trainNumber, from, to, boarding, date, classCode, quota = 'GN', passengers = [], contactEmail, contactPhone, paymentMethod = 'Demo UPI', travelInsurance = true, autoUpgrade = false, confirmOnly = false } = body;
      const tr = findTrain(trainNumber);
      if (!tr) fail(404, 'Train not found.');
      const tc = tr.classes.find((c) => c.class_code === classCode);
      if (!tc) fail(404, 'Class not found.');
      const seg = buildSegment(tr, from, to, date);
      if (!seg) fail(400, 'Invalid station segment.');
      if (!Array.isArray(passengers) || passengers.length < 1 || passengers.length > 6) fail(400, 'Add 1 to 6 passengers.');
      const effQuota = QUOTA_META[quota] ? quota : 'GN';
      const inv = ensureInv(store, trainNumber, classCode, date, effQuota);
      const needSeats = passengers.filter((p) => Number(p.age) >= 5).length;
      if (confirmOnly && inv.available_seats < needSeats) fail(409, 'Confirmed berths are not available for all passengers.');
      const fare = calcFare({ trainClass: tc, distanceKm: seg.distanceKm, quota: effQuota, passengers, travelInsurance: Boolean(travelInsurance), cateringIncluded: Boolean(tr.catering_included) });
      if (paymentMethod === 'Demo RailWallet') {
        if (user.wallet_balance < fare.grandTotal) fail(402, `Insufficient Demo RailWallet balance (₹${user.wallet_balance.toFixed(2)}).`);
        user.wallet_balance = Number((user.wallet_balance - fare.grandTotal).toFixed(2));
      }

      const pnr = String(2000000000 + Math.floor(Math.random() * 7999999999));
      const maxRac = CLASS_META[classCode]?.maxRac || 0;
      let overallStatus = 'CNF';
      const paxRecords = passengers.map((p, idx) => {
        const age = Number(p.age);
        const name = String(p.name || '').trim();
        const gender = ['M', 'F', 'T'].includes(p.gender) ? p.gender : 'M';
        const bp = p.berthPref || 'NP';
        const fp = p.foodPref || 'VEG';
        const pFare = fare.perPassengerFares[idx] || 0;
        if (age < 5) return { id: store.nextPaxId++, pnr, seq: idx + 1, name, age, gender, berth_pref: bp, food_pref: fp, booking_status: 'NOSB', current_status: 'NOSB', coach: null, berth_no: null, berth_type: 'INF', fare: 0, cancelled_at: null };
        if (inv.available_seats > 0) {
          const cursor = Math.max(1, (tc.coaches * tc.seats_per_coach) - inv.available_seats + 1);
          const ci = Math.min(tc.coaches, Math.max(1, Math.ceil(cursor / tc.seats_per_coach)));
          const bn = ((cursor - 1) % tc.seats_per_coach) + 1;
          const coach = `${tc.coach_prefix}${ci}`;
          const bt = assignBerthType(classCode, bn, bp);
          inv.available_seats -= 1;
          const st = `CNF/${coach}/${bn}/${bt}`;
          return { id: store.nextPaxId++, pnr, seq: idx + 1, name, age, gender, berth_pref: bp, food_pref: fp, booking_status: st, current_status: st, coach, berth_no: bn, berth_type: bt, fare: pFare, cancelled_at: null };
        }
        if (maxRac > 0 && inv.rac_count < maxRac) {
          inv.rac_count += 1;
          if (overallStatus === 'CNF') overallStatus = 'RAC';
          const st = `RAC/${inv.rac_count}`;
          return { id: store.nextPaxId++, pnr, seq: idx + 1, name, age, gender, berth_pref: bp, food_pref: fp, booking_status: st, current_status: st, coach: `${tc.coach_prefix}1`, berth_no: null, berth_type: 'RAC', fare: pFare, cancelled_at: null };
        }
        inv.wl_count += 1;
        overallStatus = 'WL';
        const st = `${effQuota === 'TQ' || effQuota === 'PT' ? 'TQWL' : 'GNWL'}/${inv.wl_count}`;
        return { id: store.nextPaxId++, pnr, seq: idx + 1, name, age, gender, berth_pref: bp, food_pref: fp, booking_status: st, current_status: st, coach: null, berth_no: null, berth_type: 'WL', fare: pFare, cancelled_at: null };
      });

      const booking = {
        pnr, transaction_id: `TXN${Date.now()}${Math.floor(10 + Math.random() * 89)}`, user_id: user.id,
        train_number: trainNumber, from_code: from, to_code: to, boarding_code: seg.boardingOptions.some((s) => s.station_code === boarding) ? boarding : from,
        journey_date: date, arrival_date: seg.arrivalDate, class_code: classCode, quota: effQuota, status: overallStatus,
        total_fare: fare.grandTotal, fare_breakdown_json: JSON.stringify(fare),
        contact_email: String(contactEmail || user.email).trim(), contact_phone: String(contactPhone).trim(),
        payment_method: paymentMethod, travel_insurance: travelInsurance ? 1 : 0, auto_upgrade: autoUpgrade ? 1 : 0,
        refund_amount: 0, chart_status: 'CHART NOT PREPARED', created_at: new Date().toISOString(), cancelled_at: null,
        passengers: paxRecords,
      };
      store.bookings.push(booking);
      saveStore(store);
      return { booking: enrichBooking(booking), user: publicUser(user) };
    }

    const canM = pathname.match(/^\/api\/bookings\/(\d{10})\/cancel$/);
    if (method === 'POST' && canM) {
      const b = store.bookings.find((x) => x.pnr === canM[1] && x.user_id === user.id);
      if (!b) fail(404, 'Booking not found.');
      if (b.status === 'CANCELLED') fail(409, 'Ticket already cancelled.');
      const ids = Array.isArray(body.passengerIds) ? body.passengerIds.map(Number) : [];
      const targets = ids.length ? b.passengers.filter((p) => ids.includes(p.id) && p.current_status !== 'CAN') : b.passengers.filter((p) => p.current_status !== 'CAN');
      if (!targets.length) fail(400, 'No active passengers selected.');
      const tr = findTrain(b.train_number);
      const depTime = tr?.stops.find((s) => s.station_code === b.from_code)?.departure_time || '12:00';
      const hoursBefore = Math.max(0, (new Date(`${b.journey_date}T${depTime}:00`).getTime() - Date.now()) / 3600000);
      const inv = ensureInv(store, b.train_number, b.class_code, b.journey_date, b.quota);
      let refundAdded = 0, feeTotal = 0;
      const now = new Date().toISOString();
      for (const p of targets) {
        const calc = calcRefund({ classCode: b.class_code, quota: b.quota, status: p.current_status, passengerFare: p.fare, hoursBeforeDeparture: hoursBefore });
        refundAdded += calc.refundAmount;
        feeTotal += calc.cancellationFee;
        if (p.current_status.startsWith('CNF')) inv.available_seats += 1;
        else if (p.current_status.startsWith('RAC')) inv.rac_count = Math.max(0, inv.rac_count - 1);
        else if (p.current_status.includes('WL')) inv.wl_count = Math.max(0, inv.wl_count - 1);
        p.current_status = 'CAN';
        p.cancelled_at = now;
      }
      const remActive = b.passengers.filter((p) => p.current_status !== 'CAN').length;
      b.status = remActive === 0 ? 'CANCELLED' : 'PARTIAL CAN';
      b.refund_amount = Number((b.refund_amount + refundAdded).toFixed(2));
      b.cancelled_at = now;
      if (b.payment_method === 'Demo RailWallet' && refundAdded > 0) user.wallet_balance = Number((user.wallet_balance + refundAdded).toFixed(2));
      saveStore(store);
      return { booking: enrichBooking(b), cancellationFee: feeTotal, refundAdded, user: publicUser(user) };
    }

    fail(404, `Endpoint not found: ${method} ${pathname}`);
  }

  window.RC_STATIC_API = { request };
})();
