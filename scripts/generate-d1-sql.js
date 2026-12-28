'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { getDb } = require('../server/db');

const db = getDb();
const sq = (v) => {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number') return String(v);
  return `'${String(v).replace(/'/g, "''")}'`;
};

const lines = [
  '-- Tarianis Irctc — Cloudflare D1 Schema & Seed Migration',
  '-- Apply with: npx wrangler d1 execute tarianis-irctc-db --remote --file=migrations/0001_init.sql',
  '',
  `CREATE TABLE IF NOT EXISTS stations (
  code TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  city TEXT NOT NULL,
  state TEXT NOT NULL,
  zone TEXT NOT NULL
);`,
  `CREATE TABLE IF NOT EXISTS trains (
  number TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  run_days TEXT NOT NULL,
  pantry INTEGER NOT NULL DEFAULT 0,
  catering_included INTEGER NOT NULL DEFAULT 0,
  avg_speed_kmph INTEGER NOT NULL DEFAULT 65
);`,
  `CREATE TABLE IF NOT EXISTS train_stops (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  train_number TEXT NOT NULL,
  seq INTEGER NOT NULL,
  station_code TEXT NOT NULL,
  arrival_time TEXT NOT NULL,
  departure_time TEXT NOT NULL,
  halt_min INTEGER NOT NULL DEFAULT 0,
  day_num INTEGER NOT NULL DEFAULT 1,
  distance_km INTEGER NOT NULL DEFAULT 0,
  platform TEXT NOT NULL DEFAULT '1',
  FOREIGN KEY (train_number) REFERENCES trains(number) ON DELETE CASCADE,
  FOREIGN KEY (station_code) REFERENCES stations(code),
  UNIQUE(train_number, seq),
  UNIQUE(train_number, station_code)
);`,
  'CREATE INDEX IF NOT EXISTS idx_train_stops_station ON train_stops(station_code, train_number);',
  `CREATE TABLE IF NOT EXISTS train_classes (
  train_number TEXT NOT NULL,
  class_code TEXT NOT NULL,
  coaches INTEGER NOT NULL,
  seats_per_coach INTEGER NOT NULL,
  coach_prefix TEXT NOT NULL,
  base_rate_per_km REAL NOT NULL,
  min_fare INTEGER NOT NULL,
  reservation_charge INTEGER NOT NULL,
  superfast_charge INTEGER NOT NULL,
  catering_charge INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (train_number, class_code),
  FOREIGN KEY (train_number) REFERENCES trains(number) ON DELETE CASCADE
);`,
  `CREATE TABLE IF NOT EXISTS inventory (
  train_number TEXT NOT NULL,
  class_code TEXT NOT NULL,
  journey_date TEXT NOT NULL,
  quota TEXT NOT NULL,
  available_seats INTEGER NOT NULL,
  rac_count INTEGER NOT NULL DEFAULT 0,
  wl_count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (train_number, class_code, journey_date, quota),
  FOREIGN KEY (train_number) REFERENCES trains(number) ON DELETE CASCADE
);`,
  `CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL,
  email TEXT UNIQUE NOT NULL,
  full_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  wallet_balance REAL NOT NULL DEFAULT 25000,
  created_at TEXT NOT NULL
);`,
  `CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);`,
  `CREATE TABLE IF NOT EXISTS master_passengers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  age INTEGER NOT NULL,
  gender TEXT NOT NULL,
  berth_pref TEXT NOT NULL DEFAULT 'NP',
  food_pref TEXT NOT NULL DEFAULT 'VEG',
  created_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);`,
  `CREATE TABLE IF NOT EXISTS bookings (
  pnr TEXT PRIMARY KEY,
  transaction_id TEXT UNIQUE NOT NULL,
  user_id INTEGER NOT NULL,
  train_number TEXT NOT NULL,
  from_code TEXT NOT NULL,
  to_code TEXT NOT NULL,
  boarding_code TEXT NOT NULL,
  journey_date TEXT NOT NULL,
  arrival_date TEXT NOT NULL,
  class_code TEXT NOT NULL,
  quota TEXT NOT NULL,
  status TEXT NOT NULL,
  total_fare REAL NOT NULL,
  fare_breakdown_json TEXT NOT NULL,
  contact_email TEXT NOT NULL,
  contact_phone TEXT NOT NULL,
  payment_method TEXT NOT NULL,
  travel_insurance INTEGER NOT NULL DEFAULT 1,
  auto_upgrade INTEGER NOT NULL DEFAULT 0,
  refund_amount REAL NOT NULL DEFAULT 0,
  chart_status TEXT NOT NULL DEFAULT 'CHART NOT PREPARED',
  created_at TEXT NOT NULL,
  cancelled_at TEXT,
  FOREIGN KEY (user_id) REFERENCES users(id),
  FOREIGN KEY (train_number) REFERENCES trains(number)
);`,
  `CREATE TABLE IF NOT EXISTS booking_passengers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  pnr TEXT NOT NULL,
  seq INTEGER NOT NULL,
  name TEXT NOT NULL,
  age INTEGER NOT NULL,
  gender TEXT NOT NULL,
  berth_pref TEXT NOT NULL,
  food_pref TEXT NOT NULL,
  booking_status TEXT NOT NULL,
  current_status TEXT NOT NULL,
  coach TEXT,
  berth_no INTEGER,
  berth_type TEXT,
  fare REAL NOT NULL,
  cancelled_at TEXT,
  FOREIGN KEY (pnr) REFERENCES bookings(pnr) ON DELETE CASCADE
);`,
  `CREATE TABLE IF NOT EXISTS alerts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'info',
  created_at TEXT NOT NULL
);`,
  '',
];

for (const s of db.prepare('SELECT * FROM stations ORDER BY code ASC').all()) {
  lines.push(`INSERT OR IGNORE INTO stations (code, name, city, state, zone) VALUES (${sq(s.code)}, ${sq(s.name)}, ${sq(s.city)}, ${sq(s.state)}, ${sq(s.zone)});`);
}
for (const t of db.prepare('SELECT * FROM trains ORDER BY number ASC').all()) {
  lines.push(`INSERT OR IGNORE INTO trains (number, name, type, run_days, pantry, catering_included, avg_speed_kmph) VALUES (${sq(t.number)}, ${sq(t.name)}, ${sq(t.type)}, ${sq(t.run_days)}, ${sq(t.pantry)}, ${sq(t.catering_included)}, ${sq(t.avg_speed_kmph)});`);
}
for (const ts of db.prepare('SELECT train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform FROM train_stops ORDER BY train_number, seq').all()) {
  lines.push(`INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES (${sq(ts.train_number)}, ${sq(ts.seq)}, ${sq(ts.station_code)}, ${sq(ts.arrival_time)}, ${sq(ts.departure_time)}, ${sq(ts.halt_min)}, ${sq(ts.day_num)}, ${sq(ts.distance_km)}, ${sq(ts.platform)});`);
}
for (const tc of db.prepare('SELECT * FROM train_classes ORDER BY train_number, class_code').all()) {
  lines.push(`INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES (${sq(tc.train_number)}, ${sq(tc.class_code)}, ${sq(tc.coaches)}, ${sq(tc.seats_per_coach)}, ${sq(tc.coach_prefix)}, ${sq(tc.base_rate_per_km)}, ${sq(tc.min_fare)}, ${sq(tc.reservation_charge)}, ${sq(tc.superfast_charge)}, ${sq(tc.catering_charge)});`);
}
for (const a of db.prepare('SELECT id, title, message, severity, created_at FROM alerts ORDER BY id ASC').all()) {
  const title = a.id === 1 ? 'Tarianis Irctc — Live Dynamic Cloud Mode' : a.title;
  const msg = a.id === 1
    ? 'Powered by Cloudflare Pages Functions + Cloudflare D1 SQLite database. Simulated schedules, seat inventory, PNR status, and payments — not affiliated with official IRCTC.'
    : a.message;
  lines.push(`INSERT OR IGNORE INTO alerts (id, title, message, severity, created_at) VALUES (${sq(a.id)}, ${sq(title)}, ${sq(msg)}, ${sq(a.severity)}, ${sq(a.created_at)});`);
}

const outDir = path.join(__dirname, '..', 'migrations');
fs.mkdirSync(outDir, { recursive: true });
const outFile = path.join(outDir, '0001_init.sql');
fs.writeFileSync(outFile, `${lines.join('\n')}\n`, 'utf8');
console.log(`Wrote ${outFile} (${lines.length} lines, ${fs.statSync(outFile).size} bytes)`);
