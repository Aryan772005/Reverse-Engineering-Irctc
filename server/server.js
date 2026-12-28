'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { URL } = require('node:url');

const { getDb, withTransaction } = require('./db');
const { seedDatabase, ensureInventory } = require('./seed');
const {
  hashPassword,
  verifyPassword,
  signToken,
  getSessionUser,
  setSessionCookie,
  clearSessionCookie,
} = require('./auth');
const {
  CLASS_META,
  QUOTA_META,
  calculateFare,
  calculateRefund,
  getAvailabilityDisplay,
} = require('./pricing');

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_DIR = path.join(__dirname, '..', 'public');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
};

// Initialize & seed database on boot
const db = getDb();
seedDatabase({ force: false });

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

function sendError(res, status, message, extra = {}) {
  sendJson(res, status, { error: message, ...extra });
}

function readJsonBody(req, maxBytes = 1024 * 256) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('Request body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Invalid JSON payload'));
      }
    });
    req.on('error', reject);
  });
}

function parseTimeMinutes(hhmm) {
  if (!hhmm || !hhmm.includes(':')) return 0;
  const [h, m] = hhmm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function formatDuration(minutes) {
  const hrs = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
}

function addDaysToDate(dateStr, days) {
  const d = new Date(`${dateStr}T12:00:00`);
  d.setDate(d.getDate() + days);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function isoDayOfWeek(dateStr) {
  const d = new Date(`${dateStr}T12:00:00`);
  const day = d.getDay(); // 0=Sun..6=Sat
  return day === 0 ? 7 : day; // 1=Mon..7=Sun
}

function timeBucket(hhmm) {
  const mins = parseTimeMinutes(hhmm);
  if (mins < 360) return '00-06';
  if (mins < 720) return '06-12';
  if (mins < 1080) return '12-18';
  return '18-24';
}

function isValidDateStr(s) {
  return /^\d{4}-\d{2}-\d{2}$/.test(s || '') && !Number.isNaN(Date.parse(`${s}T12:00:00`));
}

function generatePnr(database) {
  for (let i = 0; i < 20; i++) {
    const pnr = String(crypto.randomInt(2000000000, 9999999999));
    if (!database.prepare('SELECT pnr FROM bookings WHERE pnr = ?').get(pnr)) {
      return pnr;
    }
  }
  return String(Date.now()).slice(-10);
}

function assignBerthType(classCode, berthNo, pref) {
  if (classCode === 'CC' || classCode === 'EC' || classCode === '2S') {
    const mod = berthNo % 5;
    return mod === 1 || mod === 0 ? 'WS' : (mod === 3 ? 'MS' : 'AS');
  }
  if (classCode === '1A') {
    return berthNo % 2 === 1 ? 'LB' : 'UB';
  }
  if (classCode === '2A') {
    const cycle = ['LB', 'UB', 'LB', 'UB', 'SL', 'SU'];
    return cycle[(berthNo - 1) % 6];
  }
  if (pref && ['LB', 'MB', 'UB', 'SL', 'SU'].includes(pref)) return pref;
  const cycle = ['LB', 'MB', 'UB', 'LB', 'MB', 'UB', 'SL', 'SU'];
  return cycle[(berthNo - 1) % 8];
}

function buildRouteSegment(trainNumber, fromCode, toCode, journeyDate) {
  const stops = db.prepare(`
    SELECT ts.*, s.name as station_name, s.city, s.state
    FROM train_stops ts
    JOIN stations s ON s.code = ts.station_code
    WHERE ts.train_number = ?
    ORDER BY ts.seq ASC
  `).all(trainNumber);

  const fromIdx = stops.findIndex((s) => s.station_code === fromCode);
  const toIdx = stops.findIndex((s) => s.station_code === toCode);
  if (fromIdx === -1 || toIdx === -1 || fromIdx >= toIdx) return null;

  const fromStop = stops[fromIdx];
  const toStop = stops[toIdx];
  const distanceKm = toStop.distance_km - fromStop.distance_km;
  const dayDiff = toStop.day_num - fromStop.day_num;
  const depMin = parseTimeMinutes(fromStop.departure_time);
  const arrMin = parseTimeMinutes(toStop.arrival_time);
  const durationMin = dayDiff * 1440 + arrMin - depMin;
  const arrivalDate = journeyDate ? addDaysToDate(journeyDate, dayDiff) : null;

  return {
    stops,
    fromIdx,
    toIdx,
    fromStop,
    toStop,
    boardingOptions: stops.slice(fromIdx, toIdx),
    distanceKm,
    dayDiff,
    durationMin,
    durationText: formatDuration(durationMin),
    arrivalDate,
  };
}

function enrichBooking(row) {
  if (!row) return null;
  const train = db.prepare('SELECT number, name, type, pantry, catering_included FROM trains WHERE number = ?').get(row.train_number);
  const fromStation = db.prepare('SELECT code, name, city FROM stations WHERE code = ?').get(row.from_code);
  const toStation = db.prepare('SELECT code, name, city FROM stations WHERE code = ?').get(row.to_code);
  const boardingStation = db.prepare('SELECT code, name, city FROM stations WHERE code = ?').get(row.boarding_code);
  const fromStop = db.prepare('SELECT arrival_time, departure_time, platform, day_num, distance_km FROM train_stops WHERE train_number = ? AND station_code = ?').get(row.train_number, row.from_code);
  const toStop = db.prepare('SELECT arrival_time, departure_time, platform, day_num, distance_km FROM train_stops WHERE train_number = ? AND station_code = ?').get(row.train_number, row.to_code);
  const boardingStop = db.prepare('SELECT arrival_time, departure_time, platform, day_num FROM train_stops WHERE train_number = ? AND station_code = ?').get(row.train_number, row.boarding_code);
  const passengers = db.prepare('SELECT * FROM booking_passengers WHERE pnr = ? ORDER BY seq ASC').all(row.pnr);

  let fareBreakdown = null;
  try {
    fareBreakdown = JSON.parse(row.fare_breakdown_json);
  } catch {
    fareBreakdown = null;
  }

  const dayDiff = fromStop && toStop ? toStop.day_num - fromStop.day_num : 0;
  const durationMin = fromStop && toStop
    ? dayDiff * 1440 + parseTimeMinutes(toStop.arrival_time) - parseTimeMinutes(fromStop.departure_time)
    : 0;

  return {
    ...row,
    train,
    fromStation,
    toStation,
    boardingStation,
    departureTime: fromStop ? fromStop.departure_time : '--:--',
    arrivalTime: toStop ? toStop.arrival_time : '--:--',
    boardingTime: boardingStop ? boardingStop.departure_time : '--:--',
    departurePlatform: fromStop ? fromStop.platform : '1',
    arrivalPlatform: toStop ? toStop.platform : '1',
    distanceKm: fromStop && toStop ? toStop.distance_km - fromStop.distance_km : 0,
    durationText: formatDuration(Math.max(0, durationMin)),
    classMeta: CLASS_META[row.class_code] || { label: row.class_code, short: row.class_code },
    quotaMeta: QUOTA_META[row.quota] || { code: row.quota, label: row.quota },
    fareBreakdown,
    passengers: passengers.map((p) => {
      const isWL = p.current_status.startsWith('WL') || p.current_status.startsWith('TQWL');
      const isRAC = p.current_status.startsWith('RAC');
      let probability = p.current_status.startsWith('CNF') ? 100 : (p.current_status === 'CAN' ? 0 : 75);
      if (isWL) {
        const wlNum = Number(p.current_status.split('/').pop()) || 5;
        probability = Math.max(18, Math.min(89, Math.round(92 - wlNum * 3.2)));
      } else if (isRAC) {
        const racNum = Number(p.current_status.split('/')[1]) || 4;
        probability = Math.max(78, 96 - racNum * 2);
      }
      return { ...p, probability };
    }),
  };
}

async function handleApi(req, res, urlObj) {
  const pathname = urlObj.pathname;
  const method = req.method;

  // --- Metadata & Health ---
  if (method === 'GET' && pathname === '/api/health') {
    return sendJson(res, 200, { ok: true, service: 'Tarianis Irctc Simulator', now: new Date().toISOString() });
  }

  if (method === 'GET' && pathname === '/api/meta') {
    const alerts = db.prepare('SELECT * FROM alerts ORDER BY id ASC').all();
    const popularRoutes = [
      { from: 'NDLS', to: 'MMCT', label: 'New Delhi → Mumbai Central' },
      { from: 'NDLS', to: 'HWH', label: 'New Delhi → Howrah' },
      { from: 'NDLS', to: 'BSB', label: 'New Delhi → Varanasi (Vande Bharat)' },
      { from: 'NDLS', to: 'BPL', label: 'New Delhi → Bhopal (Shatabdi)' },
      { from: 'NDLS', to: 'MAS', label: 'New Delhi → Chennai Central' },
      { from: 'NDLS', to: 'SBC', label: 'New Delhi → Bengaluru' },
      { from: 'MMCT', to: 'ADI', label: 'Mumbai → Ahmedabad' },
      { from: 'NDLS', to: 'PNBE', label: 'New Delhi → Patna' },
    ];
    return sendJson(res, 200, {
      classes: CLASS_META,
      quotas: QUOTA_META,
      alerts,
      popularRoutes,
      samplePnrs: ['2849103852', '4192837465', '6573829104'],
      serverTime: new Date().toISOString(),
    });
  }

  // --- Stations ---
  if (method === 'GET' && pathname === '/api/stations') {
    const q = (urlObj.searchParams.get('q') || '').trim().toUpperCase();
    let rows;
    if (!q) {
      rows = db.prepare('SELECT * FROM stations ORDER BY code ASC LIMIT 40').all();
    } else {
      const like = `%${q}%`;
      rows = db.prepare(`
        SELECT * FROM stations
        WHERE UPPER(code) LIKE ? OR UPPER(name) LIKE ? OR UPPER(city) LIKE ? OR UPPER(state) LIKE ?
        ORDER BY CASE WHEN UPPER(code) = ? THEN 0 WHEN UPPER(code) LIKE ? THEN 1 ELSE 2 END, code ASC
        LIMIT 15
      `).all(like, like, like, like, q, `${q}%`);
    }
    return sendJson(res, 200, { stations: rows });
  }

  // --- Train list / autocomplete ---
  if (method === 'GET' && pathname === '/api/trains') {
    const q = (urlObj.searchParams.get('q') || '').trim().toUpperCase();
    let rows;
    if (!q) {
      rows = db.prepare(`
        SELECT t.*,
          (SELECT station_code FROM train_stops WHERE train_number = t.number ORDER BY seq ASC LIMIT 1) as origin,
          (SELECT station_code FROM train_stops WHERE train_number = t.number ORDER BY seq DESC LIMIT 1) as destination
        FROM trains t ORDER BY t.number ASC
      `).all();
    } else {
      const like = `%${q}%`;
      rows = db.prepare(`
        SELECT t.*,
          (SELECT station_code FROM train_stops WHERE train_number = t.number ORDER BY seq ASC LIMIT 1) as origin,
          (SELECT station_code FROM train_stops WHERE train_number = t.number ORDER BY seq DESC LIMIT 1) as destination
        FROM trains t
        WHERE UPPER(t.number) LIKE ? OR UPPER(t.name) LIKE ? OR UPPER(t.type) LIKE ?
        ORDER BY t.number ASC LIMIT 20
      `).all(like, like, like);
    }
    return sendJson(res, 200, { trains: rows });
  }

  // --- Train Schedule / Route ---
  const schedMatch = pathname.match(/^\/api\/trains\/(\d{4,6})\/schedule$/);
  if (method === 'GET' && schedMatch) {
    const num = schedMatch[1];
    const train = db.prepare('SELECT * FROM trains WHERE number = ?').get(num);
    if (!train) return sendError(res, 404, `Train ${num} not found.`);
    const stops = db.prepare(`
      SELECT ts.*, s.name as station_name, s.city, s.state, s.zone
      FROM train_stops ts
      JOIN stations s ON s.code = ts.station_code
      WHERE ts.train_number = ?
      ORDER BY ts.seq ASC
    `).all(num);
    const classes = db.prepare('SELECT * FROM train_classes WHERE train_number = ?').all(num);
    return sendJson(res, 200, {
      train: {
        ...train,
        runDaysList: train.run_days.split(',').map(Number),
      },
      stops,
      classes: classes.sort((a, b) => (CLASS_META[a.class_code]?.order || 99) - (CLASS_META[b.class_code]?.order || 99)),
    });
  }

  // --- Train Search ---
  if (method === 'GET' && pathname === '/api/trains/search') {
    const from = (urlObj.searchParams.get('from') || '').trim().toUpperCase();
    const to = (urlObj.searchParams.get('to') || '').trim().toUpperCase();
    const date = (urlObj.searchParams.get('date') || '').trim();
    const travelClass = (urlObj.searchParams.get('class') || 'ALL').trim().toUpperCase();
    const quota = (urlObj.searchParams.get('quota') || 'GN').trim().toUpperCase();
    const flexible = urlObj.searchParams.get('flexible') === '1';

    if (!from || !to) return sendError(res, 400, 'Please select both From and To stations.');
    if (from === to) return sendError(res, 400, 'Origin and Destination stations cannot be the same.');
    if (!isValidDateStr(date)) return sendError(res, 400, 'Please select a valid journey date (YYYY-MM-DD).');

    const fromStation = db.prepare('SELECT * FROM stations WHERE code = ?').get(from);
    const toStation = db.prepare('SELECT * FROM stations WHERE code = ?').get(to);
    if (!fromStation || !toStation) return sendError(res, 404, 'One or both station codes were not found.');

    const candidateTrains = db.prepare(`
      SELECT DISTINCT t.*, s1.seq as from_seq, s2.seq as to_seq
      FROM trains t
      JOIN train_stops s1 ON s1.train_number = t.number AND s1.station_code = ?
      JOIN train_stops s2 ON s2.train_number = t.number AND s2.station_code = ?
      WHERE s1.seq < s2.seq
      ORDER BY s1.departure_time ASC
    `).all(from, to);

    const targetDow = isoDayOfWeek(date);
    const effectiveQuota = QUOTA_META[quota] ? quota : 'GN';
    const results = [];

    for (const train of candidateTrains) {
      const runDays = train.run_days.split(',').map(Number);
      const runsOnDate = runDays.includes(targetDow);
      if (!runsOnDate && !flexible) continue;

      const segment = buildRouteSegment(train.number, from, to, date);
      if (!segment) continue;

      const classRows = db.prepare('SELECT * FROM train_classes WHERE train_number = ?').all(train.number)
        .sort((a, b) => (CLASS_META[a.class_code]?.order || 99) - (CLASS_META[b.class_code]?.order || 99));

      const filteredClasses = travelClass !== 'ALL' && CLASS_META[travelClass]
        ? classRows.filter((c) => c.class_code === travelClass)
        : classRows;

      if (filteredClasses.length === 0) continue;

      const classesOut = filteredClasses.map((tc) => {
        const inv = ensureInventory(db, train.number, tc.class_code, date, effectiveQuota);
        const avail = getAvailabilityDisplay(inv);
        const fare = calculateFare({
          trainClass: tc,
          distanceKm: segment.distanceKm,
          quota: effectiveQuota,
          passengers: [{ age: 30, food_pref: 'VEG' }],
          travelInsurance: false,
          cateringIncluded: Boolean(train.catering_included),
        });
        return {
          classCode: tc.class_code,
          label: CLASS_META[tc.class_code]?.label || tc.class_code,
          coachPrefix: tc.coach_prefix,
          coaches: tc.coaches,
          fare: fare.perAdultFare,
          fareBreakdown: fare,
          availability: avail,
        };
      });

      results.push({
        number: train.number,
        name: train.name,
        type: train.type,
        pantry: Boolean(train.pantry),
        cateringIncluded: Boolean(train.catering_included),
        avgSpeedKmph: train.avg_speed_kmph,
        runDays,
        runsOnDate,
        from: {
          code: fromStation.code,
          name: fromStation.name,
          city: fromStation.city,
          departureTime: segment.fromStop.departure_time,
          platform: segment.fromStop.platform,
          date,
        },
        to: {
          code: toStation.code,
          name: toStation.name,
          city: toStation.city,
          arrivalTime: segment.toStop.arrival_time,
          platform: segment.toStop.platform,
          date: segment.arrivalDate,
        },
        dayDiff: segment.dayDiff,
        distanceKm: segment.distanceKm,
        durationMin: segment.durationMin,
        durationText: segment.durationText,
        departureBucket: timeBucket(segment.fromStop.departure_time),
        arrivalBucket: timeBucket(segment.toStop.arrival_time),
        boardingOptions: segment.boardingOptions.map((s) => ({
          code: s.station_code,
          name: s.station_name,
          departureTime: s.departure_time,
          date: addDaysToDate(date, s.day_num - segment.fromStop.day_num),
        })),
        classes: classesOut,
      });
    }

    return sendJson(res, 200, {
      query: { from, to, date, class: travelClass, quota: effectiveQuota, flexible },
      fromStation,
      toStation,
      dayOfWeek: targetDow,
      count: results.length,
      trains: results,
    });
  }

  // --- 6-day Availability Calendar ---
  if (method === 'GET' && pathname === '/api/availability') {
    const trainNumber = (urlObj.searchParams.get('train') || '').trim();
    const classCode = (urlObj.searchParams.get('class') || '').trim().toUpperCase();
    const from = (urlObj.searchParams.get('from') || '').trim().toUpperCase();
    const to = (urlObj.searchParams.get('to') || '').trim().toUpperCase();
    const startDate = (urlObj.searchParams.get('date') || '').trim();
    const quota = (urlObj.searchParams.get('quota') || 'GN').trim().toUpperCase();
    const days = Math.min(7, Math.max(1, Number(urlObj.searchParams.get('days')) || 6));

    if (!trainNumber || !classCode || !isValidDateStr(startDate)) {
      return sendError(res, 400, 'Missing train, class, or valid start date.');
    }
    const train = db.prepare('SELECT * FROM trains WHERE number = ?').get(trainNumber);
    if (!train) return sendError(res, 404, 'Train not found.');
    const tCls = db.prepare('SELECT * FROM train_classes WHERE train_number = ? AND class_code = ?').get(trainNumber, classCode);
    if (!tCls) return sendError(res, 404, 'Class not available on this train.');
    const segment = buildRouteSegment(trainNumber, from, to, startDate);
    const distanceKm = segment ? segment.distanceKm : 500;
    const runDays = train.run_days.split(',').map(Number);
    const effectiveQuota = QUOTA_META[quota] ? quota : 'GN';

    const fare = calculateFare({
      trainClass: tCls,
      distanceKm,
      quota: effectiveQuota,
      passengers: [{ age: 30, food_pref: 'VEG' }],
      travelInsurance: false,
      cateringIncluded: Boolean(train.catering_included),
    });

    const calendar = [];
    for (let i = 0; i < days; i++) {
      const dt = addDaysToDate(startDate, i);
      const dow = isoDayOfWeek(dt);
      const runs = runDays.includes(dow);
      if (!runs) {
        calendar.push({ date: dt, runs: false, availability: { status: 'NOT RUNNING', code: 'NR', count: 0, bucket: 'na', probability: 0 }, fare: fare.perAdultFare });
      } else {
        const inv = ensureInventory(db, trainNumber, classCode, dt, effectiveQuota);
        calendar.push({ date: dt, runs: true, availability: getAvailabilityDisplay(inv), fare: fare.perAdultFare });
      }
    }

    return sendJson(res, 200, { trainNumber, classCode, quota: effectiveQuota, distanceKm, fare: fare.perAdultFare, fareBreakdown: fare, calendar });
  }

  // --- Charts / Coach Vacancy ---
  if (method === 'GET' && pathname === '/api/charts/vacancy') {
    const trainNumber = (urlObj.searchParams.get('train') || '').trim();
    const date = (urlObj.searchParams.get('date') || '').trim();
    if (!trainNumber || !isValidDateStr(date)) return sendError(res, 400, 'Train number and date are required.');
    const train = db.prepare('SELECT * FROM trains WHERE number = ?').get(trainNumber);
    if (!train) return sendError(res, 404, 'Train not found.');
    const classes = db.prepare('SELECT * FROM train_classes WHERE train_number = ?').all(trainNumber);
    const summary = classes.map((tc) => {
      const inv = ensureInventory(db, trainNumber, tc.class_code, date, 'GN');
      const coaches = [];
      let remaining = inv.available_seats;
      for (let i = 1; i <= tc.coaches; i++) {
        const take = Math.min(remaining, Math.max(0, Math.floor((remaining / (tc.coaches - i + 1)) + ((i * 7) % 3) - 1)));
        const vacant = i === tc.coaches ? Math.min(remaining, tc.seats_per_coach) : Math.min(take, tc.seats_per_coach);
        remaining = Math.max(0, remaining - vacant);
        coaches.push({
          coach: `${tc.coach_prefix}${i}`,
          capacity: tc.seats_per_coach,
          vacantBerths: vacant,
          sampleBerths: Array.from({ length: Math.min(vacant, 8) }, (_, idx) => `${(idx * 7 + i * 3) % tc.seats_per_coach + 1}`),
        });
      }
      return {
        classCode: tc.class_code,
        label: CLASS_META[tc.class_code]?.label || tc.class_code,
        totalVacant: inv.available_seats,
        coaches,
      };
    });
    return sendJson(res, 200, { train, date, chartStatus: 'DEMO LIVE VACANCY ESTIMATE', classes: summary });
  }

  // --- Fare Quote ---
  if (method === 'POST' && pathname === '/api/fare/quote') {
    const body = await readJsonBody(req);
    const { trainNumber, from, to, classCode, quota = 'GN', passengers = [], travelInsurance = true } = body;
    const train = db.prepare('SELECT * FROM trains WHERE number = ?').get(trainNumber);
    if (!train) return sendError(res, 404, 'Train not found.');
    const tCls = db.prepare('SELECT * FROM train_classes WHERE train_number = ? AND class_code = ?').get(trainNumber, classCode);
    if (!tCls) return sendError(res, 404, 'Class not found.');
    const segment = buildRouteSegment(trainNumber, from, to, null);
    if (!segment) return sendError(res, 400, 'Invalid station segment.');
    const breakdown = calculateFare({
      trainClass: tCls,
      distanceKm: segment.distanceKm,
      quota,
      passengers: passengers.length > 0 ? passengers : [{ age: 30, food_pref: 'VEG' }],
      travelInsurance: Boolean(travelInsurance),
      cateringIncluded: Boolean(train.catering_included),
    });
    return sendJson(res, 200, { fareBreakdown: breakdown });
  }

  // --- PNR Status Enquiry ---
  const pnrMatch = pathname.match(/^\/api\/pnr\/(\d{10})$/);
  if (method === 'GET' && pnrMatch) {
    const row = db.prepare('SELECT * FROM bookings WHERE pnr = ?').get(pnrMatch[1]);
    if (!row) return sendError(res, 404, `PNR ${pnrMatch[1]} not found in the local demo database.`);
    return sendJson(res, 200, { booking: enrichBooking(row) });
  }

  // --- Auth Endpoints ---
  if (method === 'GET' && pathname === '/api/auth/me') {
    const user = getSessionUser(req, db);
    return sendJson(res, 200, { user });
  }

  if (method === 'POST' && pathname === '/api/auth/register') {
    const body = await readJsonBody(req);
    const username = String(body.username || '').trim().toLowerCase();
    const email = String(body.email || '').trim().toLowerCase();
    const fullName = String(body.fullName || '').trim();
    const phone = String(body.phone || '').trim();
    const password = String(body.password || '');

    if (!/^[a-z0-9_]{3,24}$/.test(username)) {
      return sendError(res, 400, 'Username must be 3-24 characters (letters, numbers, underscore).');
    }
    if (!email.includes('@')) return sendError(res, 400, 'Please enter a valid email address.');
    if (fullName.length < 2) return sendError(res, 400, 'Please enter your full name.');
    if (!/^\d{10}$/.test(phone)) return sendError(res, 400, 'Please enter a valid 10-digit mobile number.');
    if (password.length < 6) return sendError(res, 400, 'Password must be at least 6 characters.');

    const exists = db.prepare('SELECT id FROM users WHERE username = ? OR email = ?').get(username, email);
    if (exists) return sendError(res, 409, 'Username or email is already registered.');

    const { hash, salt } = hashPassword(password);
    const result = db.prepare(
      'INSERT INTO users (username, email, full_name, phone, password_hash, password_salt, wallet_balance, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(username, email, fullName, phone, hash, salt, 25000, new Date().toISOString());

    const userId = Number(result.lastInsertRowid);
    const token = signToken({ uid: userId, username });
    setSessionCookie(res, token);
    const user = db.prepare('SELECT id, username, email, full_name, phone, wallet_balance, created_at FROM users WHERE id = ?').get(userId);
    return sendJson(res, 201, { user });
  }

  if (method === 'POST' && pathname === '/api/auth/login') {
    const body = await readJsonBody(req);
    const usernameOrEmail = String(body.username || '').trim().toLowerCase();
    const password = String(body.password || '');
    if (!usernameOrEmail || !password) return sendError(res, 400, 'Username and password are required.');

    const user = db.prepare('SELECT * FROM users WHERE LOWER(username) = ? OR LOWER(email) = ?').get(usernameOrEmail, usernameOrEmail);
    if (!user || !verifyPassword(password, user.password_hash, user.password_salt)) {
      return sendError(res, 401, 'Invalid username or password.');
    }

    const token = signToken({ uid: user.id, username: user.username });
    setSessionCookie(res, token);
    return sendJson(res, 200, {
      user: {
        id: user.id,
        username: user.username,
        email: user.email,
        full_name: user.full_name,
        phone: user.phone,
        wallet_balance: user.wallet_balance,
        created_at: user.created_at,
      },
    });
  }

  if (method === 'POST' && pathname === '/api/auth/logout') {
    clearSessionCookie(res);
    return sendJson(res, 200, { ok: true });
  }

  // --- Protected Routes ---
  const sessionUser = getSessionUser(req, db);

  // Master List Passengers
  if (pathname === '/api/master-passengers' || pathname.startsWith('/api/master-passengers/')) {
    if (!sessionUser) return sendError(res, 401, 'Please sign in to manage your Master List.');

    if (method === 'GET' && pathname === '/api/master-passengers') {
      const rows = db.prepare('SELECT * FROM master_passengers WHERE user_id = ? ORDER BY id ASC').all(sessionUser.id);
      return sendJson(res, 200, { passengers: rows });
    }
    if (method === 'POST' && pathname === '/api/master-passengers') {
      const body = await readJsonBody(req);
      const name = String(body.name || '').trim();
      const age = Number(body.age);
      const gender = ['M', 'F', 'T'].includes(body.gender) ? body.gender : 'M';
      const berthPref = String(body.berthPref || 'NP');
      const foodPref = String(body.foodPref || 'VEG');
      if (name.length < 2) return sendError(res, 400, 'Passenger name must be at least 2 characters.');
      if (!Number.isInteger(age) || age < 1 || age > 120) return sendError(res, 400, 'Valid age (1-120) required.');
      const r = db.prepare(
        'INSERT INTO master_passengers (user_id, name, age, gender, berth_pref, food_pref, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
      ).run(sessionUser.id, name, age, gender, berthPref, foodPref, new Date().toISOString());
      const created = db.prepare('SELECT * FROM master_passengers WHERE id = ?').get(Number(r.lastInsertRowid));
      return sendJson(res, 201, { passenger: created });
    }
    const delMatch = pathname.match(/^\/api\/master-passengers\/(\d+)$/);
    if (method === 'DELETE' && delMatch) {
      db.prepare('DELETE FROM master_passengers WHERE id = ? AND user_id = ?').run(Number(delMatch[1]), sessionUser.id);
      return sendJson(res, 200, { ok: true });
    }
  }

  // Bookings List
  if (method === 'GET' && pathname === '/api/bookings') {
    if (!sessionUser) return sendError(res, 401, 'Please sign in to view your bookings.');
    const rows = db.prepare('SELECT * FROM bookings WHERE user_id = ? ORDER BY created_at DESC').all(sessionUser.id);
    return sendJson(res, 200, { bookings: rows.map(enrichBooking) });
  }

  // Create Booking (Atomic transaction)
  if (method === 'POST' && pathname === '/api/bookings') {
    if (!sessionUser) return sendError(res, 401, 'Please sign in to book tickets.');
    const body = await readJsonBody(req);
    const {
      trainNumber,
      from,
      to,
      boarding,
      date,
      classCode,
      quota = 'GN',
      passengers = [],
      contactEmail,
      contactPhone,
      paymentMethod = 'Demo UPI',
      travelInsurance = true,
      autoUpgrade = false,
      confirmOnly = false,
    } = body;

    if (!isValidDateStr(date)) return sendError(res, 400, 'Invalid journey date.');
    if (!Array.isArray(passengers) || passengers.length < 1 || passengers.length > 6) {
      return sendError(res, 400, 'Add between 1 and 6 passengers.');
    }
    for (const p of passengers) {
      if (!p.name || String(p.name).trim().length < 2) return sendError(res, 400, 'Every passenger needs a valid name.');
      const age = Number(p.age);
      if (!Number.isInteger(age) || age < 1 || age > 120) return sendError(res, 400, 'Passenger age must be between 1 and 120.');
    }
    if (!contactPhone || !/^\d{10}$/.test(String(contactPhone).trim())) {
      return sendError(res, 400, 'Valid 10-digit contact mobile number is required.');
    }

    const train = db.prepare('SELECT * FROM trains WHERE number = ?').get(trainNumber);
    if (!train) return sendError(res, 404, 'Train not found.');
    const tCls = db.prepare('SELECT * FROM train_classes WHERE train_number = ? AND class_code = ?').get(trainNumber, classCode);
    if (!tCls) return sendError(res, 404, 'Class not available on this train.');
    const segment = buildRouteSegment(trainNumber, from, to, date);
    if (!segment) return sendError(res, 400, 'Invalid station pair for this train.');
    const effectiveQuota = QUOTA_META[quota] ? quota : 'GN';
    const boardingCode = segment.boardingOptions.some((s) => s.station_code === boarding) ? boarding : from;

    const fare = calculateFare({
      trainClass: tCls,
      distanceKm: segment.distanceKm,
      quota: effectiveQuota,
      passengers,
      travelInsurance: Boolean(travelInsurance),
      cateringIncluded: Boolean(train.catering_included),
    });

    try {
      const createdBooking = withTransaction(db, () => {
        const inv = ensureInventory(db, trainNumber, classCode, date, effectiveQuota);
        const needSeats = passengers.filter((p) => Number(p.age) >= 5).length;

        if (confirmOnly && inv.available_seats < needSeats) {
          throw Object.assign(new Error('Confirmed berths are not available for all passengers. Uncheck "Book only if confirm berths allotted" to proceed.'), { status: 409 });
        }

        if (paymentMethod === 'Demo RailWallet') {
          const freshUser = db.prepare('SELECT wallet_balance FROM users WHERE id = ?').get(sessionUser.id);
          if (freshUser.wallet_balance < fare.grandTotal) {
            throw Object.assign(new Error(`Insufficient Demo RailWallet balance (₹${freshUser.wallet_balance.toFixed(2)}). Please select another demo payment method.`), { status: 402 });
          }
          db.prepare('UPDATE users SET wallet_balance = wallet_balance - ? WHERE id = ?').run(fare.grandTotal, sessionUser.id);
        }

        let avail = inv.available_seats;
        let rac = inv.rac_count;
        let wl = inv.wl_count;
        const maxRac = CLASS_META[classCode]?.maxRac || 0;
        const pnr = generatePnr(db);
        const txId = `TXN${Date.now()}${crypto.randomInt(10, 99)}`;
        const paxRecords = [];
        let overallStatus = 'CNF';

        passengers.forEach((p, idx) => {
          const age = Number(p.age);
          const name = String(p.name).trim();
          const gender = ['M', 'F', 'T'].includes(p.gender) ? p.gender : 'M';
          const berthPref = String(p.berthPref || 'NP');
          const foodPref = String(p.foodPref || 'VEG');
          const pFare = fare.perPassengerFares[idx] || 0;

          if (age < 5) {
            paxRecords.push({
              seq: idx + 1, name, age, gender, berthPref, foodPref,
              bs: 'NOSB', cs: 'NOSB', coach: null, berthNo: null, bt: 'INF', fare: 0,
            });
            return;
          }

          if (avail > 0) {
            const seatCursor = Math.max(1, (tCls.coaches * tCls.seats_per_coach) - avail + 1);
            const coachIdx = Math.min(tCls.coaches, Math.max(1, Math.ceil(seatCursor / tCls.seats_per_coach)));
            const berthNo = ((seatCursor - 1) % tCls.seats_per_coach) + 1;
            const coach = `${tCls.coach_prefix}${coachIdx}`;
            const bt = assignBerthType(classCode, berthNo, berthPref);
            const statusStr = `CNF/${coach}/${berthNo}/${bt}`;
            avail -= 1;
            paxRecords.push({
              seq: idx + 1, name, age, gender, berthPref, foodPref,
              bs: statusStr, cs: statusStr, coach, berthNo, bt, fare: pFare,
            });
          } else if (maxRac > 0 && rac < maxRac) {
            rac += 1;
            if (overallStatus === 'CNF') overallStatus = 'RAC';
            const statusStr = `RAC/${rac}`;
            const coach = `${tCls.coach_prefix}${Math.min(tCls.coaches, 1)}`;
            paxRecords.push({
              seq: idx + 1, name, age, gender, berthPref, foodPref,
              bs: statusStr, cs: statusStr, coach, berthNo: null, bt: 'RAC', fare: pFare,
            });
          } else {
            wl += 1;
            overallStatus = 'WL';
            const prefix = effectiveQuota === 'TQ' || effectiveQuota === 'PT' ? 'TQWL' : 'GNWL';
            const statusStr = `${prefix}/${wl}`;
            paxRecords.push({
              seq: idx + 1, name, age, gender, berthPref, foodPref,
              bs: statusStr, cs: statusStr, coach: null, berthNo: null, bt: 'WL', fare: pFare,
            });
          }
        });

        db.prepare(
          'UPDATE inventory SET available_seats = ?, rac_count = ?, wl_count = ? WHERE train_number = ? AND class_code = ? AND journey_date = ? AND quota = ?'
        ).run(avail, rac, wl, trainNumber, classCode, date, effectiveQuota);

        db.prepare(`
          INSERT INTO bookings (
            pnr, transaction_id, user_id, train_number, from_code, to_code, boarding_code,
            journey_date, arrival_date, class_code, quota, status, total_fare, fare_breakdown_json,
            contact_email, contact_phone, payment_method, travel_insurance, auto_upgrade,
            refund_amount, chart_status, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'CHART NOT PREPARED', ?)
        `).run(
          pnr, txId, sessionUser.id, trainNumber, from, to, boardingCode,
          date, segment.arrivalDate, classCode, effectiveQuota, overallStatus, fare.grandTotal, JSON.stringify(fare),
          String(contactEmail || sessionUser.email).trim(), String(contactPhone).trim(), paymentMethod,
          travelInsurance ? 1 : 0, autoUpgrade ? 1 : 0, new Date().toISOString()
        );

        const insertPax = db.prepare(`
          INSERT INTO booking_passengers (
            pnr, seq, name, age, gender, berth_pref, food_pref, booking_status, current_status,
            coach, berth_no, berth_type, fare
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        for (const pr of paxRecords) {
          insertPax.run(
            pnr, pr.seq, pr.name, pr.age, pr.gender, pr.berthPref, pr.foodPref,
            pr.bs, pr.cs, pr.coach, pr.berthNo, pr.bt, pr.fare
          );
        }

        return db.prepare('SELECT * FROM bookings WHERE pnr = ?').get(pnr);
      });

      const updatedUser = db.prepare('SELECT id, username, email, full_name, phone, wallet_balance FROM users WHERE id = ?').get(sessionUser.id);
      return sendJson(res, 201, { booking: enrichBooking(createdBooking), user: updatedUser });
    } catch (err) {
      return sendError(res, err.status || 500, err.message || 'Booking failed.');
    }
  }

  // Cancel booking (full or partial passengers)
  const cancelMatch = pathname.match(/^\/api\/bookings\/(\d{10})\/cancel$/);
  if (method === 'POST' && cancelMatch) {
    if (!sessionUser) return sendError(res, 401, 'Please sign in to cancel tickets.');
    const pnr = cancelMatch[1];
    const body = await readJsonBody(req);
    const passengerIds = Array.isArray(body.passengerIds) ? body.passengerIds.map(Number) : [];

    try {
      const result = withTransaction(db, () => {
        const booking = db.prepare('SELECT * FROM bookings WHERE pnr = ? AND user_id = ?').get(pnr, sessionUser.id);
        if (!booking) throw Object.assign(new Error('Booking not found.'), { status: 404 });
        if (booking.status === 'CANCELLED') throw Object.assign(new Error('Ticket is already cancelled.'), { status: 409 });

        const allPax = db.prepare('SELECT * FROM booking_passengers WHERE pnr = ?').all(pnr);
        const targets = passengerIds.length > 0
          ? allPax.filter((p) => passengerIds.includes(p.id) && p.current_status !== 'CAN')
          : allPax.filter((p) => p.current_status !== 'CAN');

        if (targets.length === 0) throw Object.assign(new Error('No active passengers selected for cancellation.'), { status: 400 });

        const depStop = db.prepare('SELECT departure_time FROM train_stops WHERE train_number = ? AND station_code = ?').get(booking.train_number, booking.from_code);
        const depDateTime = new Date(`${booking.journey_date}T${depStop ? depStop.departure_time : '12:00'}:00`);
        const hoursBefore = Math.max(0, (depDateTime.getTime() - Date.now()) / 3600000);

        let refundAdded = 0;
        let feeTotal = 0;
        let restoreCNF = 0;
        let restoreRAC = 0;
        let restoreWL = 0;
        const now = new Date().toISOString();

        for (const p of targets) {
          const calc = calculateRefund({
            classCode: booking.class_code,
            quota: booking.quota,
            status: p.current_status,
            passengerFare: p.fare,
            hoursBeforeDeparture: hoursBefore,
          });
          refundAdded += calc.refundAmount;
          feeTotal += calc.cancellationFee;
          if (p.current_status.startsWith('CNF')) restoreCNF += 1;
          else if (p.current_status.startsWith('RAC')) restoreRAC += 1;
          else if (p.current_status.includes('WL')) restoreWL += 1;

          db.prepare('UPDATE booking_passengers SET current_status = ?, cancelled_at = ? WHERE id = ?').run('CAN', now, p.id);
        }

        // Restore inventory
        const inv = ensureInventory(db, booking.train_number, booking.class_code, booking.journey_date, booking.quota);
        db.prepare(
          'UPDATE inventory SET available_seats = ?, rac_count = ?, wl_count = ? WHERE train_number = ? AND class_code = ? AND journey_date = ? AND quota = ?'
        ).run(
          inv.available_seats + restoreCNF,
          Math.max(0, inv.rac_count - restoreRAC),
          Math.max(0, inv.wl_count - restoreWL),
          booking.train_number, booking.class_code, booking.journey_date, booking.quota
        );

        const remainingActive = db.prepare("SELECT COUNT(*) as c FROM booking_passengers WHERE pnr = ? AND current_status != 'CAN'").get(pnr).c;
        const newStatus = remainingActive === 0 ? 'CANCELLED' : 'PARTIAL CAN';
        const totalRefund = Number((booking.refund_amount + refundAdded).toFixed(2));

        db.prepare('UPDATE bookings SET status = ?, refund_amount = ?, cancelled_at = ? WHERE pnr = ?')
          .run(newStatus, totalRefund, now, pnr);

        if (booking.payment_method === 'Demo RailWallet' && refundAdded > 0) {
          db.prepare('UPDATE users SET wallet_balance = wallet_balance + ? WHERE id = ?').run(refundAdded, sessionUser.id);
        }

        return {
          booking: enrichBooking(db.prepare('SELECT * FROM bookings WHERE pnr = ?').get(pnr)),
          cancellationFee: feeTotal,
          refundAdded,
        };
      });

      const updatedUser = db.prepare('SELECT id, username, email, full_name, phone, wallet_balance FROM users WHERE id = ?').get(sessionUser.id);
      return sendJson(res, 200, { ...result, user: updatedUser });
    } catch (err) {
      return sendError(res, err.status || 500, err.message || 'Cancellation failed.');
    }
  }

  return sendError(res, 404, `API endpoint not found: ${method} ${pathname}`);
}

function serveStatic(req, res, pathname) {
  let target = pathname === '/' ? '/index.html' : pathname;
  // Support clean SPA routes like /train-search, /pnr-status, /my-bookings, etc.
  if (!path.extname(target)) {
    target = '/index.html';
  }
  const safePath = path.normalize(path.join(PUBLIC_DIR, target));
  if (!safePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  fs.readFile(safePath, (err, content) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }
    const ext = path.extname(safePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=300',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(content);
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    if (urlObj.pathname.startsWith('/api/')) {
      return await handleApi(req, res, urlObj);
    }
    return serveStatic(req, res, urlObj.pathname);
  } catch (err) {
    console.error('Server error:', err);
    return sendError(res, 500, err.message || 'Internal server error');
  }
});

const HOST = process.env.HOST || '127.0.0.1';
server.listen(PORT, HOST, () => {
  console.log(`Tarianis Irctc Demo Server running at http://${HOST}:${PORT}/`);
  console.log('Demo account: username=demo_user  password=demo1234');
});
