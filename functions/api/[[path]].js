import { SEED } from '../_seed.js';

const { CLASS_META, QUOTA_META } = SEED;
const COOKIE_NAME = 'ti_session';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const PBKDF2_ITERS = 100000;

const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS stations (code TEXT PRIMARY KEY, name TEXT NOT NULL, city TEXT NOT NULL, state TEXT NOT NULL, zone TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS trains (number TEXT PRIMARY KEY, name TEXT NOT NULL, type TEXT NOT NULL, run_days TEXT NOT NULL, pantry INTEGER NOT NULL DEFAULT 0, catering_included INTEGER NOT NULL DEFAULT 0, avg_speed_kmph INTEGER NOT NULL DEFAULT 65)`,
  `CREATE TABLE IF NOT EXISTS train_stops (id INTEGER PRIMARY KEY AUTOINCREMENT, train_number TEXT NOT NULL, seq INTEGER NOT NULL, station_code TEXT NOT NULL, arrival_time TEXT NOT NULL, departure_time TEXT NOT NULL, halt_min INTEGER NOT NULL DEFAULT 0, day_num INTEGER NOT NULL DEFAULT 1, distance_km INTEGER NOT NULL DEFAULT 0, platform TEXT NOT NULL DEFAULT '1', UNIQUE(train_number, seq), UNIQUE(train_number, station_code))`,
  `CREATE INDEX IF NOT EXISTS idx_train_stops_station ON train_stops(station_code, train_number)`,
  `CREATE TABLE IF NOT EXISTS train_classes (train_number TEXT NOT NULL, class_code TEXT NOT NULL, coaches INTEGER NOT NULL, seats_per_coach INTEGER NOT NULL, coach_prefix TEXT NOT NULL, base_rate_per_km REAL NOT NULL, min_fare INTEGER NOT NULL, reservation_charge INTEGER NOT NULL, superfast_charge INTEGER NOT NULL, catering_charge INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (train_number, class_code))`,
  `CREATE TABLE IF NOT EXISTS inventory (train_number TEXT NOT NULL, class_code TEXT NOT NULL, journey_date TEXT NOT NULL, quota TEXT NOT NULL, available_seats INTEGER NOT NULL, rac_count INTEGER NOT NULL DEFAULT 0, wl_count INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (train_number, class_code, journey_date, quota))`,
  `CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT UNIQUE NOT NULL, email TEXT UNIQUE NOT NULL, full_name TEXT NOT NULL, phone TEXT NOT NULL, password_hash TEXT NOT NULL, password_salt TEXT NOT NULL, wallet_balance REAL NOT NULL DEFAULT 25000, created_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires_at INTEGER NOT NULL, created_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS master_passengers (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, name TEXT NOT NULL, age INTEGER NOT NULL, gender TEXT NOT NULL, berth_pref TEXT NOT NULL DEFAULT 'NP', food_pref TEXT NOT NULL DEFAULT 'VEG', created_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS bookings (pnr TEXT PRIMARY KEY, transaction_id TEXT UNIQUE NOT NULL, user_id INTEGER NOT NULL, train_number TEXT NOT NULL, from_code TEXT NOT NULL, to_code TEXT NOT NULL, boarding_code TEXT NOT NULL, journey_date TEXT NOT NULL, arrival_date TEXT NOT NULL, class_code TEXT NOT NULL, quota TEXT NOT NULL, status TEXT NOT NULL, total_fare REAL NOT NULL, fare_breakdown_json TEXT NOT NULL, contact_email TEXT NOT NULL, contact_phone TEXT NOT NULL, payment_method TEXT NOT NULL, travel_insurance INTEGER NOT NULL DEFAULT 1, auto_upgrade INTEGER NOT NULL DEFAULT 0, refund_amount REAL NOT NULL DEFAULT 0, chart_status TEXT NOT NULL DEFAULT 'CHART NOT PREPARED', created_at TEXT NOT NULL, cancelled_at TEXT)`,
  `CREATE TABLE IF NOT EXISTS booking_passengers (id INTEGER PRIMARY KEY AUTOINCREMENT, pnr TEXT NOT NULL, seq INTEGER NOT NULL, name TEXT NOT NULL, age INTEGER NOT NULL, gender TEXT NOT NULL, berth_pref TEXT NOT NULL, food_pref TEXT NOT NULL, booking_status TEXT NOT NULL, current_status TEXT NOT NULL, coach TEXT, berth_no INTEGER, berth_type TEXT, fare REAL NOT NULL, cancelled_at TEXT)`,
  `CREATE TABLE IF NOT EXISTS alerts (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, message TEXT NOT NULL, severity TEXT NOT NULL DEFAULT 'info', created_at TEXT NOT NULL)`,
];

// ---- Utility helpers ----
const jsonRes = (status, data, headers = {}) => new Response(JSON.stringify(data), {
  status,
  headers: {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...headers,
  },
});

const errRes = (status, message, extra = {}) => jsonRes(status, { error: message, ...extra });

const bytesToHex = (buf) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');

const hexToBytes = (hex) => {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
};

const timingSafeEqualHex = (aHex, bHex) => {
  if (!aHex || !bHex || aHex.length !== bHex.length) return false;
  const a = hexToBytes(aHex);
  const b = hexToBytes(bHex);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
};

const randomHex = (byteLen = 16) => {
  const buf = new Uint8Array(byteLen);
  crypto.getRandomValues(buf);
  return bytesToHex(buf);
};

const sha256Hex = async (text) => {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return bytesToHex(digest);
};

const hashPassword = async (password, saltHex = randomHex(16)) => {
  const keyMat = await crypto.subtle.importKey('raw', new TextEncoder().encode(String(password)), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: hexToBytes(saltHex), iterations: PBKDF2_ITERS, hash: 'SHA-256' },
    keyMat,
    256
  );
  return { hash: bytesToHex(bits), salt: saltHex };
};

const generatePnr = () => {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return String(2000000000 + (buf[0] % 7999999999));
};

const parseCookies = (header) => {
  const out = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
  }
  return out;
};

const makeCookie = (token, maxAge = Math.floor(SESSION_TTL_MS / 1000)) =>
  `${COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Secure; Max-Age=${maxAge}`;

const roundTo5 = (v) => Math.max(5, Math.round(v / 5) * 5);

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

const formatDateOffset = (days) => {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const addDays = (dateStr, days) => {
  const d = new Date(`${dateStr}T12:00:00`);
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const isoDow = (dateStr) => {
  const d = new Date(`${dateStr}T12:00:00`).getDay();
  return d === 0 ? 7 : d;
};

const detRand = (str) => {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967296;
};

const calcFare = ({ trainClass, distanceKm, quota = 'GN', passengers = [{ age: 30, food_pref: 'VEG' }], travelInsurance = true, cateringIncluded = false }) => {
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
    distanceKm: dist, classCode: trainClass.class_code, quota, passengerCount: Math.max(1, passengers.length),
    perAdultFare: perBase + perRes + perSf + perTq + (cateringIncluded ? (trainClass.catering_charge || 0) : 0) + (cls.isAC ? Math.round((perBase + perRes + perSf + perTq) * 0.05) : 0),
    baseFare: baseTotal, reservationCharge: resTotal, superfastCharge: sfTotal, tatkalCharge: tqTotal,
    cateringCharge: catTotal, concessionDiscount: concTotal, gst: gstTotal, ticketFare,
    travelInsurance: insuranceTotal, convenienceFee: convFee, grandTotal, perPassengerFares,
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

// ---- D1 Auto-Init & Seed ----
const ensureReady = async (DB) => {
  let hasStations = false;
  try {
    const row = await DB.prepare('SELECT COUNT(*) as c FROM stations').first();
    hasStations = Boolean(row && row.c > 0);
  } catch {
    hasStations = false;
  }

  if (!hasStations) {
    await DB.batch(SCHEMA_STATEMENTS.map((sql) => DB.prepare(sql)));
    const insSt = DB.prepare('INSERT OR IGNORE INTO stations (code, name, city, state, zone) VALUES (?, ?, ?, ?, ?)');
    await DB.batch(SEED.stations.map((s) => insSt.bind(s.code, s.name, s.city, s.state, s.zone)));

    const insTr = DB.prepare('INSERT OR IGNORE INTO trains (number, name, type, run_days, pantry, catering_included, avg_speed_kmph) VALUES (?, ?, ?, ?, ?, ?, ?)');
    await DB.batch(SEED.trains.map((t) => insTr.bind(t.number, t.name, t.type, t.run_days, t.pantry, t.catering_included, t.avg_speed_kmph)));

    const insStop = DB.prepare('INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
    const stopStmts = [];
    for (const t of SEED.trains) {
      t.stops.forEach((st, i) => stopStmts.push(insStop.bind(t.number, i + 1, st.station_code, st.arrival_time, st.departure_time, st.halt_min, st.day_num, st.distance_km, st.platform)));
    }
    for (let i = 0; i < stopStmts.length; i += 80) await DB.batch(stopStmts.slice(i, i + 80));

    const insCls = DB.prepare('INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
    const clsStmts = [];
    for (const t of SEED.trains) {
      for (const c of t.classes) {
        clsStmts.push(insCls.bind(t.number, c.class_code, c.coaches, c.seats_per_coach, c.coach_prefix, c.base_rate_per_km, c.min_fare, c.reservation_charge, c.superfast_charge, c.catering_charge));
      }
    }
    for (let i = 0; i < clsStmts.length; i += 80) await DB.batch(clsStmts.slice(i, i + 80));

    const insAlert = DB.prepare('INSERT OR IGNORE INTO alerts (id, title, message, severity, created_at) VALUES (?, ?, ?, ?, ?)');
    await DB.batch(SEED.alerts.map((a) => insAlert.bind(a.id, a.title, a.message, a.severity, a.created_at)));
  }

  // Ensure demo user + sample PNRs exist even if SQL migration only created catalog tables
  const demoExists = await DB.prepare('SELECT id FROM users WHERE username = ?').bind('demo_user').first();
  if (!demoExists) {
    const now = new Date().toISOString();
    const { hash, salt } = await hashPassword('demo1234');
    await DB.prepare(
      'INSERT OR IGNORE INTO users (username, email, full_name, phone, password_hash, password_salt, wallet_balance, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    ).bind('demo_user', 'demo@tarianis-irctc.local', 'Aarav Sharma', '9876543210', hash, salt, 25000, now).run();
    const u = await DB.prepare('SELECT id FROM users WHERE username = ?').bind('demo_user').first();
    if (u) {
      await DB.batch([
        DB.prepare('INSERT INTO master_passengers (user_id, name, age, gender, berth_pref, food_pref, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(u.id, 'Aarav Sharma', 29, 'M', 'LB', 'VEG', now),
        DB.prepare('INSERT INTO master_passengers (user_id, name, age, gender, berth_pref, food_pref, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(u.id, 'Priya Sharma', 27, 'F', 'SL', 'VEG', now),
        DB.prepare('INSERT INTO master_passengers (user_id, name, age, gender, berth_pref, food_pref, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(u.id, 'Ramesh Sharma', 63, 'M', 'LB', 'VEG', now),
      ]);
      const samples = [
        { pnr: '2849103852', tx: 'TXN1000284910', train: '12952', from: 'NDLS', to: 'MMCT', offset: 3, cls: '3A', quota: 'GN', status: 'CNF', pax: [
          { name: 'Aarav Sharma', age: 29, gender: 'M', bp: 'LB', food: 'VEG', bs: 'CNF/B4/17/LB', cs: 'CNF/B4/17/LB', coach: 'B4', berthNo: 17, bt: 'LB' },
          { name: 'Priya Sharma', age: 27, gender: 'F', bp: 'SL', food: 'VEG', bs: 'CNF/B4/23/SL', cs: 'CNF/B4/23/SL', coach: 'B4', berthNo: 23, bt: 'SL' },
        ] },
        { pnr: '4192837465', tx: 'TXN1000419283', train: '22436', from: 'NDLS', to: 'BSB', offset: 5, cls: 'CC', quota: 'GN', status: 'RAC', pax: [
          { name: 'Ramesh Sharma', age: 63, gender: 'M', bp: 'WS', food: 'VEG', bs: 'RAC/7/0', cs: 'RAC/4/0', coach: 'C6', berthNo: null, bt: 'RAC' },
        ] },
        { pnr: '6573829104', tx: 'TXN1000657382', train: '12302', from: 'NDLS', to: 'HWH', offset: 2, cls: '2A', quota: 'TQ', status: 'WL', pax: [
          { name: 'Vikram Mehta', age: 34, gender: 'M', bp: 'UB', food: 'NON_VEG', bs: 'TQWL/9', cs: 'TQWL/5', coach: null, berthNo: null, bt: 'WL' },
        ] },
      ];
      for (const sb of samples) {
        const fs = await DB.prepare('SELECT * FROM train_stops WHERE train_number = ? AND station_code = ?').bind(sb.train, sb.from).first();
        const ts = await DB.prepare('SELECT * FROM train_stops WHERE train_number = ? AND station_code = ?').bind(sb.train, sb.to).first();
        const tc = await DB.prepare('SELECT * FROM train_classes WHERE train_number = ? AND class_code = ?').bind(sb.train, sb.cls).first();
        const tr = await DB.prepare('SELECT * FROM trains WHERE number = ?').bind(sb.train).first();
        if (!fs || !ts || !tc || !tr) continue;
        const jDate = formatDateOffset(sb.offset);
        const arrDate = formatDateOffset(sb.offset + Math.max(0, ts.day_num - fs.day_num));
        const fare = calcFare({ trainClass: tc, distanceKm: ts.distance_km - fs.distance_km, quota: sb.quota, passengers: sb.pax.map((p) => ({ age: p.age, food_pref: p.food })), travelInsurance: true, cateringIncluded: Boolean(tr.catering_included) });
        const stmts = [
          DB.prepare(`INSERT OR IGNORE INTO bookings (pnr, transaction_id, user_id, train_number, from_code, to_code, boarding_code, journey_date, arrival_date, class_code, quota, status, total_fare, fare_breakdown_json, contact_email, contact_phone, payment_method, travel_insurance, auto_upgrade, refund_amount, chart_status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, 0, 'CHART NOT PREPARED', ?)`)
            .bind(sb.pnr, sb.tx, u.id, sb.train, sb.from, sb.to, sb.from, jDate, arrDate, sb.cls, sb.quota, sb.status, fare.grandTotal, JSON.stringify(fare), 'demo@tarianis-irctc.local', '9876543210', 'Demo UPI', now),
        ];
        sb.pax.forEach((p, idx) => {
          stmts.push(
            DB.prepare('INSERT INTO booking_passengers (pnr, seq, name, age, gender, berth_pref, food_pref, booking_status, current_status, coach, berth_no, berth_type, fare) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
              .bind(sb.pnr, idx + 1, p.name, p.age, p.gender, p.bp, p.food, p.bs, p.cs, p.coach, p.berthNo, p.bt, fare.perPassengerFares[idx] || 0)
          );
        });
        await DB.batch(stmts);
      }
    }
  }
};

const ensureInv = async (DB, trainNumber, classCode, journeyDate, quota) => {
  const existing = await DB.prepare('SELECT * FROM inventory WHERE train_number = ? AND class_code = ? AND journey_date = ? AND quota = ?')
    .bind(trainNumber, classCode, journeyDate, quota).first();
  if (existing) return existing;

  const r = detRand(`${trainNumber}:${classCode}:${journeyDate}:${quota}`);
  const dayOffset = Math.max(0, Math.round((new Date(`${journeyDate}T12:00:00`) - new Date()) / 86400000));
  let avail = 0, rac = 0, wl = 0;
  if (quota === 'TQ' || quota === 'PT') {
    if (r < 0.55) avail = Math.floor(8 + r * 38);
    else if (r < 0.78) wl = Math.floor(3 + (r - 0.55) * 35);
    else avail = Math.floor(2 + r * 14);
  } else {
    const boost = Math.min(dayOffset * 3, 45);
    if (r < 0.68 || dayOffset > 6) avail = Math.floor(14 + r * 95 + boost);
    else if (r < 0.84 && ['SL', '3A', '3E', '2A'].includes(classCode)) rac = Math.floor(2 + (r - 0.68) * 60);
    else wl = Math.floor(2 + (r - 0.75) * 65);
  }
  await DB.prepare('INSERT OR IGNORE INTO inventory (train_number, class_code, journey_date, quota, available_seats, rac_count, wl_count) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(trainNumber, classCode, journeyDate, quota, avail, rac, wl).run();
  return DB.prepare('SELECT * FROM inventory WHERE train_number = ? AND class_code = ? AND journey_date = ? AND quota = ?')
    .bind(trainNumber, classCode, journeyDate, quota).first();
};

const getSessionUser = async (request, DB) => {
  const cookies = parseCookies(request.headers.get('Cookie'));
  const token = cookies[COOKIE_NAME];
  if (!token) return null;
  const tokenHash = await sha256Hex(token);
  const row = await DB.prepare(`
    SELECT u.id, u.username, u.email, u.full_name, u.phone, u.wallet_balance, u.created_at, s.expires_at
    FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ?
  `).bind(tokenHash).first();
  if (!row || row.expires_at < Date.now()) return null;
  const { expires_at, ...user } = row;
  return user;
};

const createSession = async (DB, userId) => {
  const token = randomHex(32);
  const tokenHash = await sha256Hex(token);
  await DB.prepare('INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
    .bind(tokenHash, userId, Date.now() + SESSION_TTL_MS, new Date().toISOString()).run();
  return token;
};

const buildSegment = async (DB, trainNumber, fromCode, toCode, journeyDate) => {
  const { results: stops } = await DB.prepare(`
    SELECT ts.*, s.name as station_name, s.city, s.state
    FROM train_stops ts JOIN stations s ON s.code = ts.station_code
    WHERE ts.train_number = ? ORDER BY ts.seq ASC
  `).bind(trainNumber).all();
  const fi = stops.findIndex((s) => s.station_code === fromCode);
  const ti = stops.findIndex((s) => s.station_code === toCode);
  if (fi === -1 || ti === -1 || fi >= ti) return null;
  const fs = stops[fi], ts = stops[ti];
  const dayDiff = ts.day_num - fs.day_num;
  const durMin = dayDiff * 1440 + parseTimeMin(ts.arrival_time) - parseTimeMin(fs.departure_time);
  return {
    stops, fromStop: fs, toStop: ts, boardingOptions: stops.slice(fi, ti),
    distanceKm: ts.distance_km - fs.distance_km, dayDiff, durationMin: durMin,
    durationText: fmtDuration(durMin), arrivalDate: journeyDate ? addDays(journeyDate, dayDiff) : null,
  };
};

const enrichBooking = async (DB, row) => {
  if (!row) return null;
  const [train, fromStation, toStation, boardingStation, fromStop, toStop, boardingStop, paxRes] = await Promise.all([
    DB.prepare('SELECT number, name, type, pantry, catering_included FROM trains WHERE number = ?').bind(row.train_number).first(),
    DB.prepare('SELECT code, name, city FROM stations WHERE code = ?').bind(row.from_code).first(),
    DB.prepare('SELECT code, name, city FROM stations WHERE code = ?').bind(row.to_code).first(),
    DB.prepare('SELECT code, name, city FROM stations WHERE code = ?').bind(row.boarding_code).first(),
    DB.prepare('SELECT arrival_time, departure_time, platform, day_num, distance_km FROM train_stops WHERE train_number = ? AND station_code = ?').bind(row.train_number, row.from_code).first(),
    DB.prepare('SELECT arrival_time, departure_time, platform, day_num, distance_km FROM train_stops WHERE train_number = ? AND station_code = ?').bind(row.train_number, row.to_code).first(),
    DB.prepare('SELECT departure_time FROM train_stops WHERE train_number = ? AND station_code = ?').bind(row.train_number, row.boarding_code).first(),
    DB.prepare('SELECT * FROM booking_passengers WHERE pnr = ? ORDER BY seq ASC').bind(row.pnr).all(),
  ]);
  let fb = null;
  try { fb = JSON.parse(row.fare_breakdown_json); } catch { /* ignore */ }
  const dayDiff = fromStop && toStop ? toStop.day_num - fromStop.day_num : 0;
  const durMin = fromStop && toStop ? dayDiff * 1440 + parseTimeMin(toStop.arrival_time) - parseTimeMin(fromStop.departure_time) : 0;
  return {
    ...row, train, fromStation, toStation, boardingStation,
    departureTime: fromStop?.departure_time || '--:--',
    arrivalTime: toStop?.arrival_time || '--:--',
    boardingTime: boardingStop?.departure_time || '--:--',
    distanceKm: fromStop && toStop ? toStop.distance_km - fromStop.distance_km : 0,
    durationText: fmtDuration(Math.max(0, durMin)),
    classMeta: CLASS_META[row.class_code] || { label: row.class_code, short: row.class_code },
    quotaMeta: QUOTA_META[row.quota] || { code: row.quota, label: row.quota },
    fareBreakdown: fb,
    passengers: (paxRes.results || []).map((p) => {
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

export async function onRequest(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const pathname = url.pathname;
  const method = request.method.toUpperCase();
  const DB = env.DB;

  if (!DB) {
    return errRes(503, 'D1 database binding "DB" is not configured yet. Add a D1 binding named DB in Cloudflare Pages Settings -> Bindings and redeploy.', { mode: 'missing-d1' });
  }

  try {
    await ensureReady(DB);

    if (method === 'GET' && pathname === '/api/health') {
      return jsonRes(200, { ok: true, mode: 'cloudflare-d1', service: 'Tarianis Irctc Dynamic Cloud', now: new Date().toISOString() });
    }

    if (method === 'GET' && pathname === '/api/meta') {
      const { results: alerts } = await DB.prepare('SELECT * FROM alerts ORDER BY id ASC').all();
      return jsonRes(200, {
        classes: CLASS_META,
        quotas: QUOTA_META,
        alerts,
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
      });
    }

    if (method === 'GET' && pathname === '/api/stations') {
      const q = (url.searchParams.get('q') || '').trim().toUpperCase();
      const res = !q
        ? await DB.prepare('SELECT * FROM stations ORDER BY code ASC LIMIT 40').all()
        : await DB.prepare('SELECT * FROM stations WHERE UPPER(code) LIKE ? OR UPPER(name) LIKE ? OR UPPER(city) LIKE ? OR UPPER(state) LIKE ? ORDER BY code ASC LIMIT 15')
          .bind(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`).all();
      return jsonRes(200, { stations: res.results || [] });
    }

    if (method === 'GET' && pathname === '/api/trains') {
      const q = (url.searchParams.get('q') || '').trim().toUpperCase();
      const sql = `
        SELECT t.*,
          (SELECT station_code FROM train_stops WHERE train_number = t.number ORDER BY seq ASC LIMIT 1) as origin,
          (SELECT station_code FROM train_stops WHERE train_number = t.number ORDER BY seq DESC LIMIT 1) as destination
        FROM trains t
        ${q ? 'WHERE UPPER(t.number) LIKE ? OR UPPER(t.name) LIKE ? OR UPPER(t.type) LIKE ?' : ''}
        ORDER BY t.number ASC
      `;
      const res = q
        ? await DB.prepare(sql).bind(`%${q}%`, `%${q}%`, `%${q}%`).all()
        : await DB.prepare(sql).all();
      return jsonRes(200, { trains: res.results || [] });
    }

    const schedM = pathname.match(/^\/api\/trains\/(\d{4,6})\/schedule$/);
    if (method === 'GET' && schedM) {
      const train = await DB.prepare('SELECT * FROM trains WHERE number = ?').bind(schedM[1]).first();
      if (!train) return errRes(404, `Train ${schedM[1]} not found.`);
      const [stopsRes, clsRes] = await Promise.all([
        DB.prepare('SELECT ts.*, s.name as station_name, s.city, s.state, s.zone FROM train_stops ts JOIN stations s ON s.code = ts.station_code WHERE ts.train_number = ? ORDER BY ts.seq ASC').bind(schedM[1]).all(),
        DB.prepare('SELECT * FROM train_classes WHERE train_number = ?').bind(schedM[1]).all(),
      ]);
      return jsonRes(200, {
        train: { ...train, runDaysList: train.run_days.split(',').map(Number) },
        stops: stopsRes.results || [],
        classes: (clsRes.results || []).sort((a, b) => (CLASS_META[a.class_code]?.order || 99) - (CLASS_META[b.class_code]?.order || 99)),
      });
    }

    if (method === 'GET' && pathname === '/api/trains/search') {
      const from = (url.searchParams.get('from') || '').trim().toUpperCase();
      const to = (url.searchParams.get('to') || '').trim().toUpperCase();
      const date = (url.searchParams.get('date') || '').trim();
      const travelClass = (url.searchParams.get('class') || 'ALL').trim().toUpperCase();
      const quota = (url.searchParams.get('quota') || 'GN').trim().toUpperCase();
      const flexible = url.searchParams.get('flexible') === '1';

      if (!from || !to) return errRes(400, 'Please select both From and To stations.');
      if (from === to) return errRes(400, 'Origin and Destination stations cannot be the same.');
      if (!isValidDate(date)) return errRes(400, 'Please select a valid journey date.');

      const [fromStation, toStation, candRes] = await Promise.all([
        DB.prepare('SELECT * FROM stations WHERE code = ?').bind(from).first(),
        DB.prepare('SELECT * FROM stations WHERE code = ?').bind(to).first(),
        DB.prepare(`
          SELECT DISTINCT t.* FROM trains t
          JOIN train_stops s1 ON s1.train_number = t.number AND s1.station_code = ?
          JOIN train_stops s2 ON s2.train_number = t.number AND s2.station_code = ?
          WHERE s1.seq < s2.seq ORDER BY s1.departure_time ASC
        `).bind(from, to).all(),
      ]);
      if (!fromStation || !toStation) return errRes(404, 'One or both station codes were not found.');

      const dow = isoDow(date);
      const effQuota = QUOTA_META[quota] ? quota : 'GN';
      const results = [];
      for (const train of candRes.results || []) {
        const runDays = train.run_days.split(',').map(Number);
        const runsOnDate = runDays.includes(dow);
        if (!runsOnDate && !flexible) continue;
        const seg = await buildSegment(DB, train.number, from, to, date);
        if (!seg) continue;
        const { results: clsRows } = await DB.prepare('SELECT * FROM train_classes WHERE train_number = ?').bind(train.number).all();
        const sortedCls = (clsRows || []).sort((a, b) => (CLASS_META[a.class_code]?.order || 99) - (CLASS_META[b.class_code]?.order || 99));
        const filteredCls = travelClass !== 'ALL' && CLASS_META[travelClass] ? sortedCls.filter((c) => c.class_code === travelClass) : sortedCls;
        if (!filteredCls.length) continue;

        const classesOut = await Promise.all(filteredCls.map(async (tc) => {
          const inv = await ensureInv(DB, train.number, tc.class_code, date, effQuota);
          const fare = calcFare({ trainClass: tc, distanceKm: seg.distanceKm, quota: effQuota, travelInsurance: false, cateringIncluded: Boolean(train.catering_included) });
          return { classCode: tc.class_code, label: CLASS_META[tc.class_code]?.label || tc.class_code, coachPrefix: tc.coach_prefix, coaches: tc.coaches, fare: fare.perAdultFare, fareBreakdown: fare, availability: availDisplay(inv) };
        }));

        results.push({
          number: train.number, name: train.name, type: train.type, pantry: Boolean(train.pantry), cateringIncluded: Boolean(train.catering_included), avgSpeedKmph: train.avg_speed_kmph,
          runDays, runsOnDate,
          from: { code: fromStation.code, name: fromStation.name, city: fromStation.city, departureTime: seg.fromStop.departure_time, platform: seg.fromStop.platform, date },
          to: { code: toStation.code, name: toStation.name, city: toStation.city, arrivalTime: seg.toStop.arrival_time, platform: seg.toStop.platform, date: seg.arrivalDate },
          dayDiff: seg.dayDiff, distanceKm: seg.distanceKm, durationMin: seg.durationMin, durationText: seg.durationText,
          departureBucket: timeBucket(seg.fromStop.departure_time), arrivalBucket: timeBucket(seg.toStop.arrival_time),
          boardingOptions: seg.boardingOptions.map((s) => ({ code: s.station_code, name: s.station_name, departureTime: s.departure_time, date: addDays(date, s.day_num - seg.fromStop.day_num) })),
          classes: classesOut,
        });
      }
      return jsonRes(200, { query: { from, to, date, class: travelClass, quota: effQuota, flexible }, fromStation, toStation, dayOfWeek: dow, count: results.length, trains: results });
    }

    if (method === 'GET' && pathname === '/api/availability') {
      const trainNumber = (url.searchParams.get('train') || '').trim();
      const classCode = (url.searchParams.get('class') || '').trim().toUpperCase();
      const from = (url.searchParams.get('from') || '').trim().toUpperCase();
      const to = (url.searchParams.get('to') || '').trim().toUpperCase();
      const startDate = (url.searchParams.get('date') || '').trim();
      const quota = (url.searchParams.get('quota') || 'GN').trim().toUpperCase();
      const days = Math.min(7, Math.max(1, Number(url.searchParams.get('days')) || 6));
      if (!trainNumber || !classCode || !isValidDate(startDate)) return errRes(400, 'Missing train, class, or valid start date.');
      const [train, tc] = await Promise.all([
        DB.prepare('SELECT * FROM trains WHERE number = ?').bind(trainNumber).first(),
        DB.prepare('SELECT * FROM train_classes WHERE train_number = ? AND class_code = ?').bind(trainNumber, classCode).first(),
      ]);
      if (!train || !tc) return errRes(404, 'Train or class not found.');
      const seg = await buildSegment(DB, trainNumber, from, to, startDate);
      const dist = seg ? seg.distanceKm : 500;
      const runDays = train.run_days.split(',').map(Number);
      const effQuota = QUOTA_META[quota] ? quota : 'GN';
      const fare = calcFare({ trainClass: tc, distanceKm: dist, quota: effQuota, travelInsurance: false, cateringIncluded: Boolean(train.catering_included) });
      const calendar = [];
      for (let i = 0; i < days; i++) {
        const dt = addDays(startDate, i);
        const runs = runDays.includes(isoDow(dt));
        if (!runs) calendar.push({ date: dt, runs: false, availability: { status: 'NOT RUNNING', code: 'NR', count: 0, bucket: 'na', probability: 0 }, fare: fare.perAdultFare });
        else {
          const inv = await ensureInv(DB, trainNumber, classCode, dt, effQuota);
          calendar.push({ date: dt, runs: true, availability: availDisplay(inv), fare: fare.perAdultFare });
        }
      }
      return jsonRes(200, { trainNumber, classCode, quota: effQuota, distanceKm: dist, fare: fare.perAdultFare, fareBreakdown: fare, calendar });
    }

    if (method === 'GET' && pathname === '/api/charts/vacancy') {
      const trainNumber = (url.searchParams.get('train') || '').trim();
      const date = (url.searchParams.get('date') || '').trim();
      if (!trainNumber || !isValidDate(date)) return errRes(400, 'Train and date are required.');
      const train = await DB.prepare('SELECT * FROM trains WHERE number = ?').bind(trainNumber).first();
      if (!train) return errRes(404, 'Train not found.');
      const { results: classes } = await DB.prepare('SELECT * FROM train_classes WHERE train_number = ?').bind(trainNumber).all();
      const out = await Promise.all((classes || []).map(async (tc) => {
        const inv = await ensureInv(DB, trainNumber, tc.class_code, date, 'GN');
        let rem = inv.available_seats;
        const coaches = [];
        for (let i = 1; i <= tc.coaches; i++) {
          const take = Math.min(rem, Math.max(0, Math.floor((rem / (tc.coaches - i + 1)) + ((i * 7) % 3) - 1)));
          const vacant = i === tc.coaches ? Math.min(rem, tc.seats_per_coach) : Math.min(take, tc.seats_per_coach);
          rem = Math.max(0, rem - vacant);
          coaches.push({ coach: `${tc.coach_prefix}${i}`, capacity: tc.seats_per_coach, vacantBerths: vacant, sampleBerths: Array.from({ length: Math.min(vacant, 8) }, (_, idx) => `${(idx * 7 + i * 3) % tc.seats_per_coach + 1}`) });
        }
        return { classCode: tc.class_code, label: CLASS_META[tc.class_code]?.label || tc.class_code, totalVacant: inv.available_seats, coaches };
      }));
      return jsonRes(200, { train, date, chartStatus: 'LIVE D1 VACANCY ESTIMATE', classes: out });
    }

    if (method === 'POST' && pathname === '/api/fare/quote') {
      const body = await request.json();
      const [train, tc] = await Promise.all([
        DB.prepare('SELECT * FROM trains WHERE number = ?').bind(body.trainNumber).first(),
        DB.prepare('SELECT * FROM train_classes WHERE train_number = ? AND class_code = ?').bind(body.trainNumber, body.classCode).first(),
      ]);
      if (!train || !tc) return errRes(404, 'Train or class not found.');
      const seg = await buildSegment(DB, body.trainNumber, body.from, body.to, null);
      if (!seg) return errRes(400, 'Invalid station segment.');
      return jsonRes(200, {
        fareBreakdown: calcFare({ trainClass: tc, distanceKm: seg.distanceKm, quota: body.quota || 'GN', passengers: body.passengers?.length ? body.passengers : [{ age: 30, food_pref: 'VEG' }], travelInsurance: Boolean(body.travelInsurance), cateringIncluded: Boolean(train.catering_included) }),
      });
    }

    const pnrM = pathname.match(/^\/api\/pnr\/(\d{10})$/);
    if (method === 'GET' && pnrM) {
      const row = await DB.prepare('SELECT * FROM bookings WHERE pnr = ?').bind(pnrM[1]).first();
      if (!row) return errRes(404, `PNR ${pnrM[1]} not found in the cloud database.`);
      return jsonRes(200, { booking: await enrichBooking(DB, row) });
    }

    if (method === 'GET' && pathname === '/api/auth/me') {
      return jsonRes(200, { user: await getSessionUser(request, DB) });
    }

    if (method === 'POST' && pathname === '/api/auth/register') {
      const body = await request.json();
      const username = String(body.username || '').trim().toLowerCase();
      const email = String(body.email || '').trim().toLowerCase();
      const fullName = String(body.fullName || '').trim();
      const phone = String(body.phone || '').trim();
      const password = String(body.password || '');
      if (!/^[a-z0-9_]{3,24}$/.test(username)) return errRes(400, 'Username must be 3-24 characters (letters, numbers, underscore).');
      if (!email.includes('@')) return errRes(400, 'Valid email required.');
      if (fullName.length < 2) return errRes(400, 'Full name required.');
      if (!/^\d{10}$/.test(phone)) return errRes(400, 'Valid 10-digit mobile number required.');
      if (password.length < 6) return errRes(400, 'Password must be at least 6 characters.');

      const exists = await DB.prepare('SELECT id FROM users WHERE username = ? OR email = ?').bind(username, email).first();
      if (exists) return errRes(409, 'Username or email is already registered.');
      const { hash, salt } = await hashPassword(password);
      const r = await DB.prepare('INSERT INTO users (username, email, full_name, phone, password_hash, password_salt, wallet_balance, created_at) VALUES (?, ?, ?, ?, ?, ?, 25000, ?)')
        .bind(username, email, fullName, phone, hash, salt, new Date().toISOString()).run();
      const userId = Number(r.meta.last_row_id);
      const token = await createSession(DB, userId);
      const user = await DB.prepare('SELECT id, username, email, full_name, phone, wallet_balance, created_at FROM users WHERE id = ?').bind(userId).first();
      return jsonRes(201, { user }, { 'Set-Cookie': makeCookie(token) });
    }

    if (method === 'POST' && pathname === '/api/auth/login') {
      const body = await request.json();
      const ukey = String(body.username || '').trim().toLowerCase();
      const user = await DB.prepare('SELECT * FROM users WHERE LOWER(username) = ? OR LOWER(email) = ?').bind(ukey, ukey).first();
      if (!user) return errRes(401, 'Invalid username or password.');
      const { hash } = await hashPassword(body.password || '', user.password_salt);
      if (!timingSafeEqualHex(hash, user.password_hash)) return errRes(401, 'Invalid username or password.');
      const token = await createSession(DB, user.id);
      return jsonRes(200, {
        user: { id: user.id, username: user.username, email: user.email, full_name: user.full_name, phone: user.phone, wallet_balance: user.wallet_balance, created_at: user.created_at },
      }, { 'Set-Cookie': makeCookie(token) });
    }

    if (method === 'POST' && pathname === '/api/auth/logout') {
      const token = parseCookies(request.headers.get('Cookie'))[COOKIE_NAME];
      if (token) {
        await DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256Hex(token)).run();
      }
      return jsonRes(200, { ok: true }, { 'Set-Cookie': makeCookie('', 0) });
    }

    // ---- Protected Routes ----
    const sessionUser = await getSessionUser(request, DB);
    if (!sessionUser) return errRes(401, 'Please sign in first.');

    if (method === 'GET' && pathname === '/api/master-passengers') {
      const res = await DB.prepare('SELECT * FROM master_passengers WHERE user_id = ? ORDER BY id ASC').bind(sessionUser.id).all();
      return jsonRes(200, { passengers: res.results || [] });
    }
    if (method === 'POST' && pathname === '/api/master-passengers') {
      const body = await request.json();
      const name = String(body.name || '').trim();
      const age = Number(body.age);
      if (name.length < 2 || !Number.isInteger(age) || age < 1 || age > 120) return errRes(400, 'Valid passenger name and age required.');
      const r = await DB.prepare('INSERT INTO master_passengers (user_id, name, age, gender, berth_pref, food_pref, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .bind(sessionUser.id, name, age, ['M', 'F', 'T'].includes(body.gender) ? body.gender : 'M', body.berthPref || 'NP', body.foodPref || 'VEG', new Date().toISOString()).run();
      const created = await DB.prepare('SELECT * FROM master_passengers WHERE id = ?').bind(Number(r.meta.last_row_id)).first();
      return jsonRes(201, { passenger: created });
    }
    const delMpM = pathname.match(/^\/api\/master-passengers\/(\d+)$/);
    if (method === 'DELETE' && delMpM) {
      await DB.prepare('DELETE FROM master_passengers WHERE id = ? AND user_id = ?').bind(Number(delMpM[1]), sessionUser.id).run();
      return jsonRes(200, { ok: true });
    }

    if (method === 'GET' && pathname === '/api/bookings') {
      const res = await DB.prepare('SELECT * FROM bookings WHERE user_id = ? ORDER BY created_at DESC').bind(sessionUser.id).all();
      const enriched = await Promise.all((res.results || []).map((row) => enrichBooking(DB, row)));
      return jsonRes(200, { bookings: enriched });
    }

    if (method === 'POST' && pathname === '/api/bookings') {
      const body = await request.json();
      const { trainNumber, from, to, boarding, date, classCode, quota = 'GN', passengers = [], contactEmail, contactPhone, paymentMethod = 'Demo UPI', travelInsurance = true, autoUpgrade = false, confirmOnly = false } = body;
      if (!isValidDate(date)) return errRes(400, 'Invalid journey date.');
      if (!Array.isArray(passengers) || passengers.length < 1 || passengers.length > 6) return errRes(400, 'Add between 1 and 6 passengers.');
      if (!/^\d{10}$/.test(String(contactPhone || '').trim())) return errRes(400, 'Valid 10-digit contact mobile number required.');

      const [train, tc] = await Promise.all([
        DB.prepare('SELECT * FROM trains WHERE number = ?').bind(trainNumber).first(),
        DB.prepare('SELECT * FROM train_classes WHERE train_number = ? AND class_code = ?').bind(trainNumber, classCode).first(),
      ]);
      if (!train || !tc) return errRes(404, 'Train or class not found.');
      const seg = await buildSegment(DB, trainNumber, from, to, date);
      if (!seg) return errRes(400, 'Invalid station segment.');
      const effQuota = QUOTA_META[quota] ? quota : 'GN';
      const inv = await ensureInv(DB, trainNumber, classCode, date, effQuota);
      const needSeats = passengers.filter((p) => Number(p.age) >= 5).length;
      if (confirmOnly && inv.available_seats < needSeats) return errRes(409, 'Confirmed berths are not available for all passengers.');

      const fare = calcFare({ trainClass: tc, distanceKm: seg.distanceKm, quota: effQuota, passengers, travelInsurance: Boolean(travelInsurance), cateringIncluded: Boolean(train.catering_included) });
      const freshUser = await DB.prepare('SELECT wallet_balance FROM users WHERE id = ?').bind(sessionUser.id).first();
      if (paymentMethod === 'Demo RailWallet' && freshUser.wallet_balance < fare.grandTotal) {
        return errRes(402, `Insufficient Demo RailWallet balance (₹${freshUser.wallet_balance.toFixed(2)}).`);
      }

      let avail = inv.available_seats, rac = inv.rac_count, wl = inv.wl_count;
      const maxRac = CLASS_META[classCode]?.maxRac || 0;
      const pnr = generatePnr();
      const txId = `TXN${Date.now()}${randomHex(2).toUpperCase()}`;
      let overallStatus = 'CNF';
      const now = new Date().toISOString();

      const paxRows = passengers.map((p, idx) => {
        const age = Number(p.age);
        const name = String(p.name || '').trim();
        const gender = ['M', 'F', 'T'].includes(p.gender) ? p.gender : 'M';
        const bp = p.berthPref || 'NP';
        const fp = p.foodPref || 'VEG';
        const pFare = fare.perPassengerFares[idx] || 0;
        if (age < 5) return { seq: idx + 1, name, age, gender, bp, fp, bs: 'NOSB', cs: 'NOSB', coach: null, berthNo: null, bt: 'INF', fare: 0 };
        if (avail > 0) {
          const cursor = Math.max(1, (tc.coaches * tc.seats_per_coach) - avail + 1);
          const ci = Math.min(tc.coaches, Math.max(1, Math.ceil(cursor / tc.seats_per_coach)));
          const bn = ((cursor - 1) % tc.seats_per_coach) + 1;
          const coach = `${tc.coach_prefix}${ci}`;
          const bt = assignBerthType(classCode, bn, bp);
          avail -= 1;
          const st = `CNF/${coach}/${bn}/${bt}`;
          return { seq: idx + 1, name, age, gender, bp, fp, bs: st, cs: st, coach, berthNo: bn, bt, fare: pFare };
        }
        if (maxRac > 0 && rac < maxRac) {
          rac += 1;
          if (overallStatus === 'CNF') overallStatus = 'RAC';
          const st = `RAC/${rac}`;
          return { seq: idx + 1, name, age, gender, bp, fp, bs: st, cs: st, coach: `${tc.coach_prefix}1`, berthNo: null, bt: 'RAC', fare: pFare };
        }
        wl += 1;
        overallStatus = 'WL';
        const st = `${effQuota === 'TQ' || effQuota === 'PT' ? 'TQWL' : 'GNWL'}/${wl}`;
        return { seq: idx + 1, name, age, gender, bp, fp, bs: st, cs: st, coach: null, berthNo: null, bt: 'WL', fare: pFare };
      });

      const boardingCode = seg.boardingOptions.some((s) => s.station_code === boarding) ? boarding : from;
      const stmts = [
        DB.prepare('UPDATE inventory SET available_seats = ?, rac_count = ?, wl_count = ? WHERE train_number = ? AND class_code = ? AND journey_date = ? AND quota = ?')
          .bind(avail, rac, wl, trainNumber, classCode, date, effQuota),
        DB.prepare(`INSERT INTO bookings (pnr, transaction_id, user_id, train_number, from_code, to_code, boarding_code, journey_date, arrival_date, class_code, quota, status, total_fare, fare_breakdown_json, contact_email, contact_phone, payment_method, travel_insurance, auto_upgrade, refund_amount, chart_status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'CHART NOT PREPARED', ?)`)
          .bind(pnr, txId, sessionUser.id, trainNumber, from, to, boardingCode, date, seg.arrivalDate, classCode, effQuota, overallStatus, fare.grandTotal, JSON.stringify(fare), String(contactEmail || sessionUser.email).trim(), String(contactPhone).trim(), paymentMethod, travelInsurance ? 1 : 0, autoUpgrade ? 1 : 0, now),
        ...paxRows.map((pr) =>
          DB.prepare('INSERT INTO booking_passengers (pnr, seq, name, age, gender, berth_pref, food_pref, booking_status, current_status, coach, berth_no, berth_type, fare) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
            .bind(pnr, pr.seq, pr.name, pr.age, pr.gender, pr.bp, pr.fp, pr.bs, pr.cs, pr.coach, pr.berthNo, pr.bt, pr.fare)
        ),
      ];
      if (paymentMethod === 'Demo RailWallet') {
        stmts.push(DB.prepare('UPDATE users SET wallet_balance = wallet_balance - ? WHERE id = ?').bind(fare.grandTotal, sessionUser.id));
      }
      await DB.batch(stmts);

      const [createdRow, updatedUser] = await Promise.all([
        DB.prepare('SELECT * FROM bookings WHERE pnr = ?').bind(pnr).first(),
        DB.prepare('SELECT id, username, email, full_name, phone, wallet_balance FROM users WHERE id = ?').bind(sessionUser.id).first(),
      ]);
      return jsonRes(201, { booking: await enrichBooking(DB, createdRow), user: updatedUser });
    }

    const canM = pathname.match(/^\/api\/bookings\/(\d{10})\/cancel$/);
    if (method === 'POST' && canM) {
      const pnr = canM[1];
      const body = await request.json().catch(() => ({}));
      const booking = await DB.prepare('SELECT * FROM bookings WHERE pnr = ? AND user_id = ?').bind(pnr, sessionUser.id).first();
      if (!booking) return errRes(404, 'Booking not found.');
      if (booking.status === 'CANCELLED') return errRes(409, 'Ticket is already cancelled.');
      const { results: allPax } = await DB.prepare('SELECT * FROM booking_passengers WHERE pnr = ?').bind(pnr).all();
      const ids = Array.isArray(body.passengerIds) ? body.passengerIds.map(Number) : [];
      const targets = ids.length ? (allPax || []).filter((p) => ids.includes(p.id) && p.current_status !== 'CAN') : (allPax || []).filter((p) => p.current_status !== 'CAN');
      if (!targets.length) return errRes(400, 'No active passengers selected.');

      const depStop = await DB.prepare('SELECT departure_time FROM train_stops WHERE train_number = ? AND station_code = ?').bind(booking.train_number, booking.from_code).first();
      const hoursBefore = Math.max(0, (new Date(`${booking.journey_date}T${depStop?.departure_time || '12:00'}:00`).getTime() - Date.now()) / 3600000);
      const inv = await ensureInv(DB, booking.train_number, booking.class_code, booking.journey_date, booking.quota);

      let refundAdded = 0, feeTotal = 0, rCNF = 0, rRAC = 0, rWL = 0;
      const now = new Date().toISOString();
      const stmts = [];
      for (const p of targets) {
        const calc = calcRefund({ classCode: booking.class_code, quota: booking.quota, status: p.current_status, passengerFare: p.fare, hoursBeforeDeparture: hoursBefore });
        refundAdded += calc.refundAmount;
        feeTotal += calc.cancellationFee;
        if (p.current_status.startsWith('CNF')) rCNF += 1;
        else if (p.current_status.startsWith('RAC')) rRAC += 1;
        else if (p.current_status.includes('WL')) rWL += 1;
        stmts.push(DB.prepare('UPDATE booking_passengers SET current_status = ?, cancelled_at = ? WHERE id = ?').bind('CAN', now, p.id));
      }

      const remActive = (allPax || []).length - (allPax || []).filter((p) => p.current_status === 'CAN').length - targets.length;
      const newStatus = remActive <= 0 ? 'CANCELLED' : 'PARTIAL CAN';
      const totalRefund = Number((booking.refund_amount + refundAdded).toFixed(2));
      stmts.push(
        DB.prepare('UPDATE inventory SET available_seats = ?, rac_count = ?, wl_count = ? WHERE train_number = ? AND class_code = ? AND journey_date = ? AND quota = ?')
          .bind(inv.available_seats + rCNF, Math.max(0, inv.rac_count - rRAC), Math.max(0, inv.wl_count - rWL), booking.train_number, booking.class_code, booking.journey_date, booking.quota),
        DB.prepare('UPDATE bookings SET status = ?, refund_amount = ?, cancelled_at = ? WHERE pnr = ?')
          .bind(newStatus, totalRefund, now, pnr)
      );
      if (booking.payment_method === 'Demo RailWallet' && refundAdded > 0) {
        stmts.push(DB.prepare('UPDATE users SET wallet_balance = wallet_balance + ? WHERE id = ?').bind(refundAdded, sessionUser.id));
      }
      await DB.batch(stmts);

      const [updatedRow, updatedUser] = await Promise.all([
        DB.prepare('SELECT * FROM bookings WHERE pnr = ?').bind(pnr).first(),
        DB.prepare('SELECT id, username, email, full_name, phone, wallet_balance FROM users WHERE id = ?').bind(sessionUser.id).first(),
      ]);
      return jsonRes(200, { booking: await enrichBooking(DB, updatedRow), cancellationFee: feeTotal, refundAdded, user: updatedUser });
    }

    return errRes(404, `API endpoint not found: ${method} ${pathname}`);
  } catch (err) {
    console.error(JSON.stringify({ level: 'error', path: pathname, method, message: err?.message || String(err) }));
    return errRes(500, err?.message || 'Internal server error');
  }
}
