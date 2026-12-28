-- Tarianis Irctc — Cloudflare D1 Schema & Seed Migration
-- Apply with: npx wrangler d1 execute tarianis-irctc-db --remote --file=migrations/0001_init.sql

CREATE TABLE IF NOT EXISTS stations (
  code TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  city TEXT NOT NULL,
  state TEXT NOT NULL,
  zone TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS trains (
  number TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  run_days TEXT NOT NULL,
  pantry INTEGER NOT NULL DEFAULT 0,
  catering_included INTEGER NOT NULL DEFAULT 0,
  avg_speed_kmph INTEGER NOT NULL DEFAULT 65
);
CREATE TABLE IF NOT EXISTS train_stops (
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
);
CREATE INDEX IF NOT EXISTS idx_train_stops_station ON train_stops(station_code, train_number);
CREATE TABLE IF NOT EXISTS train_classes (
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
);
CREATE TABLE IF NOT EXISTS inventory (
  train_number TEXT NOT NULL,
  class_code TEXT NOT NULL,
  journey_date TEXT NOT NULL,
  quota TEXT NOT NULL,
  available_seats INTEGER NOT NULL,
  rac_count INTEGER NOT NULL DEFAULT 0,
  wl_count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (train_number, class_code, journey_date, quota),
  FOREIGN KEY (train_number) REFERENCES trains(number) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT UNIQUE NOT NULL,
  email TEXT UNIQUE NOT NULL,
  full_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  wallet_balance REAL NOT NULL DEFAULT 25000,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS master_passengers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  age INTEGER NOT NULL,
  gender TEXT NOT NULL,
  berth_pref TEXT NOT NULL DEFAULT 'NP',
  food_pref TEXT NOT NULL DEFAULT 'VEG',
  created_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS bookings (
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
);
CREATE TABLE IF NOT EXISTS booking_passengers (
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
);
CREATE TABLE IF NOT EXISTS alerts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'info',
  created_at TEXT NOT NULL
);

INSERT OR IGNORE INTO stations (code, name, city, state, zone) VALUES ('ADI', 'Ahmedabad Jn', 'Ahmedabad', 'Gujarat', 'WR');
INSERT OR IGNORE INTO stations (code, name, city, state, zone) VALUES ('AGC', 'Agra Cantt', 'Agra', 'Uttar Pradesh', 'NCR');
INSERT OR IGNORE INTO stations (code, name, city, state, zone) VALUES ('AII', 'Ajmer Jn', 'Ajmer', 'Rajasthan', 'NWR');
INSERT OR IGNORE INTO stations (code, name, city, state, zone) VALUES ('ASR', 'Amritsar Jn', 'Amritsar', 'Punjab', 'NR');
INSERT OR IGNORE INTO stations (code, name, city, state, zone) VALUES ('BDTS', 'Bandra Terminus', 'Mumbai', 'Maharashtra', 'WR');
INSERT OR IGNORE INTO stations (code, name, city, state, zone) VALUES ('BPL', 'Bhopal Jn', 'Bhopal', 'Madhya Pradesh', 'WCR');
INSERT OR IGNORE INTO stations (code, name, city, state, zone) VALUES ('BRC', 'Vadodara Jn', 'Vadodara', 'Gujarat', 'WR');
INSERT OR IGNORE INTO stations (code, name, city, state, zone) VALUES ('BSB', 'Varanasi Jn', 'Varanasi', 'Uttar Pradesh', 'NR');
INSERT OR IGNORE INTO stations (code, name, city, state, zone) VALUES ('BZA', 'Vijayawada Jn', 'Vijayawada', 'Andhra Pradesh', 'SCR');
INSERT OR IGNORE INTO stations (code, name, city, state, zone) VALUES ('CDG', 'Chandigarh Jn', 'Chandigarh', 'Chandigarh', 'NR');
INSERT OR IGNORE INTO stations (code, name, city, state, zone) VALUES ('CNB', 'Kanpur Central', 'Kanpur', 'Uttar Pradesh', 'NCR');
INSERT OR IGNORE INTO stations (code, name, city, state, zone) VALUES ('CSMT', 'Chhatrapati Shivaji Maharaj Terminus', 'Mumbai', 'Maharashtra', 'CR');
INSERT OR IGNORE INTO stations (code, name, city, state, zone) VALUES ('DDU', 'Pt. DD Upadhyaya Jn', 'Mughalsarai', 'Uttar Pradesh', 'ECR');
INSERT OR IGNORE INTO stations (code, name, city, state, zone) VALUES ('DHN', 'Dhanbad Jn', 'Dhanbad', 'Jharkhand', 'ECR');
INSERT OR IGNORE INTO stations (code, name, city, state, zone) VALUES ('GHY', 'Guwahati', 'Guwahati', 'Assam', 'NFR');
INSERT OR IGNORE INTO stations (code, name, city, state, zone) VALUES ('GWL', 'Gwalior Jn', 'Gwalior', 'Madhya Pradesh', 'NCR');
INSERT OR IGNORE INTO stations (code, name, city, state, zone) VALUES ('HWH', 'Howrah Jn', 'Kolkata', 'West Bengal', 'ER');
INSERT OR IGNORE INTO stations (code, name, city, state, zone) VALUES ('JP', 'Jaipur Jn', 'Jaipur', 'Rajasthan', 'NWR');
INSERT OR IGNORE INTO stations (code, name, city, state, zone) VALUES ('KOTA', 'Kota Jn', 'Kota', 'Rajasthan', 'WCR');
INSERT OR IGNORE INTO stations (code, name, city, state, zone) VALUES ('KPD', 'Katpadi Jn', 'Vellore', 'Tamil Nadu', 'SR');
INSERT OR IGNORE INTO stations (code, name, city, state, zone) VALUES ('LKO', 'Lucknow NR', 'Lucknow', 'Uttar Pradesh', 'NR');
INSERT OR IGNORE INTO stations (code, name, city, state, zone) VALUES ('MAS', 'MGR Chennai Central', 'Chennai', 'Tamil Nadu', 'SR');
INSERT OR IGNORE INTO stations (code, name, city, state, zone) VALUES ('MMCT', 'Mumbai Central', 'Mumbai', 'Maharashtra', 'WR');
INSERT OR IGNORE INTO stations (code, name, city, state, zone) VALUES ('MYS', 'Mysuru Jn', 'Mysuru', 'Karnataka', 'SWR');
INSERT OR IGNORE INTO stations (code, name, city, state, zone) VALUES ('NDLS', 'New Delhi', 'New Delhi', 'Delhi', 'NR');
INSERT OR IGNORE INTO stations (code, name, city, state, zone) VALUES ('NGP', 'Nagpur Jn', 'Nagpur', 'Maharashtra', 'CR');
INSERT OR IGNORE INTO stations (code, name, city, state, zone) VALUES ('NJP', 'New Jalpaiguri', 'Siliguri', 'West Bengal', 'NFR');
INSERT OR IGNORE INTO stations (code, name, city, state, zone) VALUES ('NZM', 'Hazrat Nizamuddin', 'New Delhi', 'Delhi', 'NR');
INSERT OR IGNORE INTO stations (code, name, city, state, zone) VALUES ('PNBE', 'Patna Jn', 'Patna', 'Bihar', 'ECR');
INSERT OR IGNORE INTO stations (code, name, city, state, zone) VALUES ('PRYJ', 'Prayagraj Jn', 'Prayagraj', 'Uttar Pradesh', 'NCR');
INSERT OR IGNORE INTO stations (code, name, city, state, zone) VALUES ('PUNE', 'Pune Jn', 'Pune', 'Maharashtra', 'CR');
INSERT OR IGNORE INTO stations (code, name, city, state, zone) VALUES ('PURI', 'Puri', 'Puri', 'Odisha', 'ECoR');
INSERT OR IGNORE INTO stations (code, name, city, state, zone) VALUES ('RKMP', 'Rani Kamalapati', 'Bhopal', 'Madhya Pradesh', 'WCR');
INSERT OR IGNORE INTO stations (code, name, city, state, zone) VALUES ('RTM', 'Ratlam Jn', 'Ratlam', 'Madhya Pradesh', 'WR');
INSERT OR IGNORE INTO stations (code, name, city, state, zone) VALUES ('SBC', 'KSR Bengaluru City Jn', 'Bengaluru', 'Karnataka', 'SWR');
INSERT OR IGNORE INTO stations (code, name, city, state, zone) VALUES ('SC', 'Secunderabad Jn', 'Hyderabad', 'Telangana', 'SCR');
INSERT OR IGNORE INTO stations (code, name, city, state, zone) VALUES ('ST', 'Surat', 'Surat', 'Gujarat', 'WR');
INSERT OR IGNORE INTO stations (code, name, city, state, zone) VALUES ('VGLJ', 'Virangana Lakshmibai Jhansi', 'Jhansi', 'Uttar Pradesh', 'NCR');
INSERT OR IGNORE INTO trains (number, name, type, run_days, pantry, catering_included, avg_speed_kmph) VALUES ('12001', 'RKMP NDLS SHATABDI', 'Shatabdi', '1,2,3,4,5,6,7', 1, 1, 85);
INSERT OR IGNORE INTO trains (number, name, type, run_days, pantry, catering_included, avg_speed_kmph) VALUES ('12002', 'NDLS SHATABDI EXP', 'Shatabdi', '1,2,3,4,5,6,7', 1, 1, 85);
INSERT OR IGNORE INTO trains (number, name, type, run_days, pantry, catering_included, avg_speed_kmph) VALUES ('12008', 'MYS MAS SHATABDI', 'Shatabdi', '1,2,4,5,6,7', 1, 1, 73);
INSERT OR IGNORE INTO trains (number, name, type, run_days, pantry, catering_included, avg_speed_kmph) VALUES ('12009', 'MMCT ADI SHATABDI', 'Shatabdi', '1,2,3,4,5,6', 1, 1, 79);
INSERT OR IGNORE INTO trains (number, name, type, run_days, pantry, catering_included, avg_speed_kmph) VALUES ('12010', 'ADI MMCT SHATABDI', 'Shatabdi', '1,2,3,4,5,6', 1, 1, 79);
INSERT OR IGNORE INTO trains (number, name, type, run_days, pantry, catering_included, avg_speed_kmph) VALUES ('12050', 'GATIMAAN EXPRESS', 'Shatabdi', '1,2,3,4,6,7', 1, 1, 98);
INSERT OR IGNORE INTO trains (number, name, type, run_days, pantry, catering_included, avg_speed_kmph) VALUES ('12164', 'MAS LTT EXPRESS', 'Express', '1,2,3,4,5,6,7', 1, 0, 58);
INSERT OR IGNORE INTO trains (number, name, type, run_days, pantry, catering_included, avg_speed_kmph) VALUES ('12260', 'NDLS SDAH DURONTO', 'Duronto', '1,2,4,5,6', 1, 1, 84);
INSERT OR IGNORE INTO trains (number, name, type, run_days, pantry, catering_included, avg_speed_kmph) VALUES ('12301', 'NDLS RAJDHANI EXP', 'Rajdhani', '1,2,3,4,5,6', 1, 1, 85);
INSERT OR IGNORE INTO trains (number, name, type, run_days, pantry, catering_included, avg_speed_kmph) VALUES ('12302', 'HOWRAH RAJDHANI', 'Rajdhani', '1,2,3,4,6,7', 1, 1, 85);
INSERT OR IGNORE INTO trains (number, name, type, run_days, pantry, catering_included, avg_speed_kmph) VALUES ('12393', 'SAMPOORNA KRANTI', 'Superfast', '1,2,3,4,5,6,7', 1, 0, 74);
INSERT OR IGNORE INTO trains (number, name, type, run_days, pantry, catering_included, avg_speed_kmph) VALUES ('12394', 'SAMPOORNA KRANTI', 'Superfast', '1,2,3,4,5,6,7', 1, 0, 74);
INSERT OR IGNORE INTO trains (number, name, type, run_days, pantry, catering_included, avg_speed_kmph) VALUES ('12424', 'DBRT RAJDHANI EXP', 'Rajdhani', '1,2,3,4,5,6,7', 1, 1, 78);
INSERT OR IGNORE INTO trains (number, name, type, run_days, pantry, catering_included, avg_speed_kmph) VALUES ('12621', 'TAMIL NADU EXP', 'Superfast', '1,2,3,4,5,6,7', 1, 0, 66);
INSERT OR IGNORE INTO trains (number, name, type, run_days, pantry, catering_included, avg_speed_kmph) VALUES ('12622', 'TAMIL NADU EXP', 'Superfast', '1,2,3,4,5,6,7', 1, 0, 66);
INSERT OR IGNORE INTO trains (number, name, type, run_days, pantry, catering_included, avg_speed_kmph) VALUES ('12802', 'PURUSHOTTAM EXP', 'Superfast', '1,2,3,4,5,6,7', 1, 0, 62);
INSERT OR IGNORE INTO trains (number, name, type, run_days, pantry, catering_included, avg_speed_kmph) VALUES ('12903', 'GOLDEN TEMPLE MAIL', 'Superfast', '1,2,3,4,5,6,7', 1, 0, 61);
INSERT OR IGNORE INTO trains (number, name, type, run_days, pantry, catering_included, avg_speed_kmph) VALUES ('12904', 'GOLDEN TEMPLE MAIL', 'Superfast', '1,2,3,4,5,6,7', 1, 0, 61);
INSERT OR IGNORE INTO trains (number, name, type, run_days, pantry, catering_included, avg_speed_kmph) VALUES ('12951', 'NDLS TEJAS RAJDHANI', 'Rajdhani', '1,2,3,4,5,6,7', 1, 1, 89);
INSERT OR IGNORE INTO trains (number, name, type, run_days, pantry, catering_included, avg_speed_kmph) VALUES ('12952', 'MUMBAI TEJAS RAJDHANI', 'Rajdhani', '1,2,3,4,5,6,7', 1, 1, 89);
INSERT OR IGNORE INTO trains (number, name, type, run_days, pantry, catering_included, avg_speed_kmph) VALUES ('12953', 'AUGUST KRANTI RAJ EXP', 'Rajdhani', '1,2,3,4,5,6,7', 1, 1, 82);
INSERT OR IGNORE INTO trains (number, name, type, run_days, pantry, catering_included, avg_speed_kmph) VALUES ('12954', 'AK TEJAS RAJDHANI EX', 'Rajdhani', '1,2,3,4,5,6,7', 1, 1, 82);
INSERT OR IGNORE INTO trains (number, name, type, run_days, pantry, catering_included, avg_speed_kmph) VALUES ('12957', 'NDLS SJ RAJDHANI', 'Rajdhani', '1,2,3,4,5,6,7', 1, 1, 78);
INSERT OR IGNORE INTO trains (number, name, type, run_days, pantry, catering_included, avg_speed_kmph) VALUES ('12958', 'SBIB SJ RAJDHANI', 'Rajdhani', '1,2,3,4,5,6,7', 1, 1, 78);
INSERT OR IGNORE INTO trains (number, name, type, run_days, pantry, catering_included, avg_speed_kmph) VALUES ('20608', 'MAS MYS VANDE BHARAT', 'Vande Bharat', '1,2,4,5,6,7', 1, 1, 77);
INSERT OR IGNORE INTO trains (number, name, type, run_days, pantry, catering_included, avg_speed_kmph) VALUES ('22435', 'VANDE BHARAT EXP', 'Vande Bharat', '1,2,3,5,6,7', 1, 1, 95);
INSERT OR IGNORE INTO trains (number, name, type, run_days, pantry, catering_included, avg_speed_kmph) VALUES ('22436', 'VANDE BHARAT EXP', 'Vande Bharat', '1,2,3,5,6,7', 1, 1, 95);
INSERT OR IGNORE INTO trains (number, name, type, run_days, pantry, catering_included, avg_speed_kmph) VALUES ('22691', 'NZM RAJDHANI EXP', 'Rajdhani', '1,2,3,4,5,6,7', 1, 1, 72);
INSERT OR IGNORE INTO trains (number, name, type, run_days, pantry, catering_included, avg_speed_kmph) VALUES ('22692', 'SBC RAJDHANI EXP', 'Rajdhani', '1,2,3,4,5,6,7', 1, 1, 72);
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12001', 1, 'RKMP', '--:--', '15:10', 0, 1, 0, '1');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12001', 2, 'BPL', '15:25', '15:35', 10, 1, 7, '2');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12001', 3, 'VGLJ', '18:35', '18:43', 8, 1, 298, '2');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12001', 4, 'GWL', '19:48', '19:53', 5, 1, 395, '2');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12001', 5, 'AGC', '21:15', '21:20', 5, 1, 513, '1');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12001', 6, 'NDLS', '23:50', '--:--', 0, 1, 708, '1');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12002', 1, 'NDLS', '--:--', '06:00', 0, 1, 0, '1');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12002', 2, 'AGC', '07:50', '07:55', 5, 1, 195, '2');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12002', 3, 'GWL', '09:15', '09:20', 5, 1, 313, '1');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12002', 4, 'VGLJ', '10:35', '10:43', 8, 1, 410, '1');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12002', 5, 'BPL', '14:05', '14:15', 10, 1, 701, '1');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12002', 6, 'RKMP', '14:40', '--:--', 0, 1, 708, '1');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12008', 1, 'MYS', '--:--', '14:15', 0, 1, 0, '1');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12008', 2, 'SBC', '16:15', '16:20', 5, 1, 138, '1');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12008', 3, 'KPD', '19:20', '19:22', 2, 1, 367, '2');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12008', 4, 'MAS', '21:25', '--:--', 0, 1, 497, '3');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12009', 1, 'MMCT', '--:--', '06:20', 0, 1, 0, '1');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12009', 2, 'ST', '09:10', '09:15', 5, 1, 263, '1');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12009', 3, 'BRC', '10:42', '10:47', 5, 1, 392, '1');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12009', 4, 'ADI', '12:40', '--:--', 0, 1, 493, '2');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12010', 1, 'ADI', '--:--', '14:50', 0, 1, 0, '2');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12010', 2, 'BRC', '16:20', '16:25', 5, 1, 101, '2');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12010', 3, 'ST', '17:55', '18:00', 5, 1, 230, '2');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12010', 4, 'MMCT', '21:15', '--:--', 0, 1, 493, '1');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12050', 1, 'NZM', '--:--', '08:10', 0, 1, 0, '5');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12050', 2, 'AGC', '09:50', '09:55', 5, 1, 188, '1');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12050', 3, 'GWL', '11:08', '11:10', 2, 1, 306, '1');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12050', 4, 'VGLJ', '12:35', '--:--', 0, 1, 403, '2');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12164', 1, 'MAS', '--:--', '18:25', 0, 1, 0, '8');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12164', 2, 'PUNE', '12:40', '12:50', 10, 2, 1089, '1');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12164', 3, 'CSMT', '16:15', '--:--', 0, 2, 1281, '14');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12260', 1, 'NDLS', '--:--', '19:45', 0, 1, 0, '12');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12260', 2, 'CNB', '00:25', '00:30', 5, 2, 440, '1');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12260', 3, 'DDU', '04:05', '04:12', 7, 2, 787, '1');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12260', 4, 'DHN', '08:40', '08:45', 5, 2, 1188, '2');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12260', 5, 'HWH', '12:35', '--:--', 0, 2, 1451, '11');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12301', 1, 'HWH', '--:--', '16:50', 0, 1, 0, '9');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12301', 2, 'DHN', '19:55', '20:00', 5, 1, 263, '2');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12301', 3, 'DDU', '00:45', '00:55', 10, 2, 664, '5');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12301', 4, 'PRYJ', '02:45', '02:47', 2, 2, 817, '4');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12301', 5, 'CNB', '04:50', '04:55', 5, 2, 1011, '6');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12301', 6, 'NDLS', '10:05', '--:--', 0, 2, 1451, '16');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12302', 1, 'NDLS', '--:--', '16:50', 0, 1, 0, '9');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12302', 2, 'CNB', '21:32', '21:37', 5, 1, 440, '1');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12302', 3, 'PRYJ', '23:43', '23:45', 2, 1, 634, '1');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12302', 4, 'DDU', '01:55', '02:05', 10, 2, 787, '2');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12302', 5, 'DHN', '06:33', '06:38', 5, 2, 1188, '3');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12302', 6, 'HWH', '09:55', '--:--', 0, 2, 1451, '9');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12393', 1, 'PNBE', '--:--', '19:25', 0, 1, 0, '4');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12393', 2, 'DDU', '22:22', '22:32', 10, 1, 214, '5');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12393', 3, 'PRYJ', '00:45', '00:50', 5, 2, 367, '6');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12393', 4, 'CNB', '03:05', '03:10', 5, 2, 561, '5');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12393', 5, 'NDLS', '07:55', '--:--', 0, 2, 1001, '15');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12394', 1, 'NDLS', '--:--', '17:30', 0, 1, 0, '14');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12394', 2, 'CNB', '22:22', '22:27', 5, 1, 440, '3');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12394', 3, 'PRYJ', '00:50', '00:55', 5, 2, 634, '2');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12394', 4, 'DDU', '03:18', '03:28', 10, 2, 787, '1');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12394', 5, 'PNBE', '06:35', '--:--', 0, 2, 1001, '1');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12424', 1, 'NDLS', '--:--', '16:20', 0, 1, 0, '12');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12424', 2, 'CNB', '21:05', '21:10', 5, 1, 440, '1');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12424', 3, 'PRYJ', '23:10', '23:12', 2, 1, 634, '1');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12424', 4, 'DDU', '01:30', '01:40', 10, 2, 787, '2');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12424', 5, 'PNBE', '04:05', '04:15', 10, 2, 1001, '1');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12424', 6, 'NJP', '12:55', '13:05', 10, 2, 1489, '2');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12424', 7, 'GHY', '18:55', '--:--', 0, 2, 1906, '1');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12621', 1, 'MAS', '--:--', '22:00', 0, 1, 0, '2');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12621', 2, 'BZA', '04:05', '04:15', 10, 2, 431, '6');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12621', 3, 'NGP', '14:15', '14:25', 10, 2, 1092, '2');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12621', 4, 'BPL', '20:10', '20:20', 10, 2, 1481, '2');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12621', 5, 'VGLJ', '23:55', '00:03', 8, 3, 1772, '2');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12621', 6, 'GWL', '01:15', '01:18', 3, 3, 1869, '2');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12621', 7, 'AGC', '03:05', '03:10', 5, 3, 1987, '2');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12621', 8, 'NDLS', '06:30', '--:--', 0, 3, 2182, '5');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12622', 1, 'NDLS', '--:--', '21:05', 0, 1, 0, '7');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12622', 2, 'AGC', '23:25', '23:30', 5, 1, 195, '1');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12622', 3, 'GWL', '01:12', '01:15', 3, 2, 313, '1');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12622', 4, 'VGLJ', '02:35', '02:43', 8, 2, 410, '1');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12622', 5, 'BPL', '06:35', '06:45', 10, 2, 701, '1');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12622', 6, 'NGP', '12:50', '13:00', 10, 2, 1090, '1');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12622', 7, 'BZA', '23:15', '23:25', 10, 2, 1751, '1');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12622', 8, 'MAS', '06:15', '--:--', 0, 3, 2182, '4');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12802', 1, 'NDLS', '--:--', '22:40', 0, 1, 0, '15');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12802', 2, 'CNB', '04:00', '04:05', 5, 2, 440, '4');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12802', 3, 'PRYJ', '06:55', '07:00', 5, 2, 634, '1');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12802', 4, 'DDU', '09:50', '10:00', 10, 2, 787, '2');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12802', 5, 'PURI', '04:55', '--:--', 0, 3, 1852, '1');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12903', 1, 'MMCT', '--:--', '18:45', 0, 1, 0, '2');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12903', 2, 'ST', '22:18', '22:23', 5, 1, 263, '1');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12903', 3, 'BRC', '23:52', '00:02', 10, 2, 392, '2');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12903', 4, 'RTM', '03:25', '03:30', 5, 2, 653, '5');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12903', 5, 'KOTA', '07:10', '07:20', 10, 2, 919, '3');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12903', 6, 'NZM', '14:05', '14:20', 15, 2, 1377, '4');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12903', 7, 'ASR', '23:45', '--:--', 0, 2, 1832, '2');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12904', 1, 'ASR', '--:--', '18:55', 0, 1, 0, '1');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12904', 2, 'NZM', '04:00', '04:15', 15, 2, 455, '6');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12904', 3, 'KOTA', '10:35', '10:45', 10, 2, 913, '1');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12904', 4, 'RTM', '14:25', '14:30', 5, 2, 1179, '4');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12904', 5, 'BRC', '18:10', '18:20', 10, 2, 1440, '3');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12904', 6, 'ST', '19:52', '19:57', 5, 2, 1569, '2');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12904', 7, 'MMCT', '23:35', '--:--', 0, 2, 1832, '5');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12951', 1, 'MMCT', '--:--', '17:00', 0, 1, 0, '1');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12951', 2, 'ST', '19:43', '19:48', 5, 1, 263, '2');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12951', 3, 'BRC', '21:06', '21:16', 10, 1, 392, '1');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12951', 4, 'RTM', '00:25', '00:28', 3, 2, 653, '5');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12951', 5, 'KOTA', '03:15', '03:25', 10, 2, 919, '2');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12951', 6, 'NDLS', '08:32', '--:--', 0, 2, 1384, '3');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12952', 1, 'NDLS', '--:--', '16:55', 0, 1, 0, '3');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12952', 2, 'KOTA', '21:30', '21:40', 10, 1, 465, '1');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12952', 3, 'RTM', '00:25', '00:28', 3, 2, 731, '4');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12952', 4, 'BRC', '03:40', '03:50', 10, 2, 992, '2');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12952', 5, 'ST', '05:13', '05:18', 5, 2, 1121, '1');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12952', 6, 'MMCT', '08:35', '--:--', 0, 2, 1384, '1');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12953', 1, 'MMCT', '--:--', '17:10', 0, 1, 0, '3');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12953', 2, 'ST', '20:10', '20:15', 5, 1, 263, '1');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12953', 3, 'BRC', '21:40', '21:50', 10, 1, 392, '2');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12953', 4, 'RTM', '01:10', '01:15', 5, 2, 653, '5');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12953', 5, 'KOTA', '04:15', '04:25', 10, 2, 919, '1');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12953', 6, 'NZM', '09:43', '--:--', 0, 2, 1377, '4');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12954', 1, 'NZM', '--:--', '17:15', 0, 1, 0, '2');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12954', 2, 'KOTA', '22:10', '22:20', 10, 1, 458, '1');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12954', 3, 'RTM', '01:20', '01:25', 5, 2, 724, '4');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12954', 4, 'BRC', '04:50', '05:00', 10, 2, 985, '2');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12954', 5, 'ST', '06:28', '06:33', 5, 2, 1114, '1');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12954', 6, 'MMCT', '10:05', '--:--', 0, 2, 1377, '4');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12957', 1, 'ADI', '--:--', '17:50', 0, 1, 0, '1');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12957', 2, 'AII', '00:15', '00:25', 10, 2, 492, '2');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12957', 3, 'JP', '02:20', '02:30', 10, 2, 626, '1');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12957', 4, 'NDLS', '07:30', '--:--', 0, 2, 934, '2');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12958', 1, 'NDLS', '--:--', '19:55', 0, 1, 0, '2');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12958', 2, 'JP', '00:25', '00:35', 10, 2, 308, '1');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12958', 3, 'AII', '02:35', '02:45', 10, 2, 442, '1');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('12958', 4, 'ADI', '09:30', '--:--', 0, 2, 934, '1');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('20608', 1, 'MAS', '--:--', '05:50', 0, 1, 0, '2');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('20608', 2, 'KPD', '07:23', '07:25', 2, 1, 130, '1');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('20608', 3, 'SBC', '10:20', '10:25', 5, 1, 359, '7');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('20608', 4, 'MYS', '12:20', '--:--', 0, 1, 497, '1');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('22435', 1, 'BSB', '--:--', '15:00', 0, 1, 0, '1');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('22435', 2, 'PRYJ', '16:30', '16:32', 2, 1, 125, '1');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('22435', 3, 'CNB', '18:30', '18:32', 2, 1, 319, '2');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('22435', 4, 'NDLS', '23:00', '--:--', 0, 1, 759, '16');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('22436', 1, 'NDLS', '--:--', '06:00', 0, 1, 0, '16');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('22436', 2, 'CNB', '10:08', '10:10', 2, 1, 440, '1');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('22436', 3, 'PRYJ', '12:08', '12:10', 2, 1, 634, '1');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('22436', 4, 'BSB', '14:00', '--:--', 0, 1, 759, '1');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('22691', 1, 'SBC', '--:--', '20:00', 0, 1, 0, '1');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('22691', 2, 'SC', '07:05', '07:20', 15, 2, 708, '1');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('22691', 3, 'NGP', '15:05', '15:10', 5, 2, 1285, '2');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('22691', 4, 'BPL', '20:10', '20:18', 8, 2, 1674, '2');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('22691', 5, 'VGLJ', '23:35', '23:43', 8, 2, 1965, '2');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('22691', 6, 'NZM', '05:30', '--:--', 0, 3, 2368, '3');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('22692', 1, 'NZM', '--:--', '19:50', 0, 1, 0, '1');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('22692', 2, 'VGLJ', '00:25', '00:33', 8, 2, 403, '1');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('22692', 3, 'BPL', '03:50', '03:58', 8, 2, 694, '1');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('22692', 4, 'NGP', '09:05', '09:10', 5, 2, 1083, '1');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('22692', 5, 'SC', '17:05', '17:20', 15, 2, 1660, '1');
INSERT OR IGNORE INTO train_stops (train_number, seq, station_code, arrival_time, departure_time, halt_min, day_num, distance_km, platform) VALUES ('22692', 6, 'SBC', '05:20', '--:--', 0, 3, 2368, '1');
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12001', 'CC', 12, 78, 'C', 1.52, 360, 40, 45, 195);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12001', 'EC', 2, 52, 'E', 2.85, 760, 60, 75, 280);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12002', 'CC', 12, 78, 'C', 1.52, 360, 40, 45, 195);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12002', 'EC', 2, 52, 'E', 2.85, 760, 60, 75, 280);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12008', 'CC', 12, 78, 'C', 1.52, 360, 40, 45, 195);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12008', 'EC', 2, 52, 'E', 2.85, 760, 60, 75, 280);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12009', 'CC', 12, 78, 'C', 1.52, 360, 40, 45, 195);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12009', 'EC', 2, 52, 'E', 2.85, 760, 60, 75, 280);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12010', 'CC', 12, 78, 'C', 1.52, 360, 40, 45, 195);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12010', 'EC', 2, 52, 'E', 2.85, 760, 60, 75, 280);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12050', 'CC', 12, 78, 'C', 1.52, 360, 40, 45, 195);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12050', 'EC', 2, 52, 'E', 2.85, 760, 60, 75, 280);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12164', '2A', 2, 52, 'A', 1.76, 580, 50, 0, 0);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12164', '2S', 2, 108, 'D', 0.34, 65, 15, 0, 0);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12164', '3A', 4, 72, 'B', 1.24, 380, 40, 0, 0);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12164', 'SL', 10, 72, 'S', 0.56, 145, 20, 0, 0);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12260', '1A', 1, 24, 'H', 3.4, 1150, 60, 75, 380);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12260', '2A', 2, 52, 'A', 2.04, 700, 50, 45, 290);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12260', '3A', 6, 72, 'B', 1.45, 480, 40, 45, 240);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12260', 'SL', 6, 72, 'S', 0.68, 210, 20, 45, 160);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12301', '1A', 2, 24, 'H', 3.55, 1200, 60, 75, 410);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12301', '2A', 4, 52, 'A', 2.15, 750, 50, 45, 320);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12301', '3A', 10, 72, 'B', 1.52, 500, 40, 45, 280);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12302', '1A', 2, 24, 'H', 3.55, 1200, 60, 75, 410);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12302', '2A', 4, 52, 'A', 2.15, 750, 50, 45, 320);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12302', '3A', 10, 72, 'B', 1.52, 500, 40, 45, 280);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12393', '1A', 1, 24, 'H', 3.15, 1050, 60, 75, 0);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12393', '2A', 2, 52, 'A', 1.88, 620, 50, 45, 0);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12393', '3A', 5, 72, 'B', 1.32, 420, 40, 45, 0);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12393', '3E', 2, 83, 'M', 1.18, 350, 40, 45, 0);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12393', 'SL', 8, 72, 'S', 0.62, 165, 20, 30, 0);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12394', '1A', 1, 24, 'H', 3.15, 1050, 60, 75, 0);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12394', '2A', 2, 52, 'A', 1.88, 620, 50, 45, 0);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12394', '3A', 5, 72, 'B', 1.32, 420, 40, 45, 0);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12394', '3E', 2, 83, 'M', 1.18, 350, 40, 45, 0);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12394', 'SL', 8, 72, 'S', 0.62, 165, 20, 30, 0);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12424', '1A', 2, 24, 'H', 3.55, 1200, 60, 75, 410);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12424', '2A', 4, 52, 'A', 2.15, 750, 50, 45, 320);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12424', '3A', 10, 72, 'B', 1.52, 500, 40, 45, 280);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12621', '1A', 1, 24, 'H', 3.15, 1050, 60, 75, 0);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12621', '2A', 2, 52, 'A', 1.88, 620, 50, 45, 0);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12621', '3A', 5, 72, 'B', 1.32, 420, 40, 45, 0);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12621', '3E', 2, 83, 'M', 1.18, 350, 40, 45, 0);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12621', 'SL', 8, 72, 'S', 0.62, 165, 20, 30, 0);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12622', '1A', 1, 24, 'H', 3.15, 1050, 60, 75, 0);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12622', '2A', 2, 52, 'A', 1.88, 620, 50, 45, 0);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12622', '3A', 5, 72, 'B', 1.32, 420, 40, 45, 0);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12622', '3E', 2, 83, 'M', 1.18, 350, 40, 45, 0);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12622', 'SL', 8, 72, 'S', 0.62, 165, 20, 30, 0);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12802', '1A', 1, 24, 'H', 3.15, 1050, 60, 75, 0);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12802', '2A', 2, 52, 'A', 1.88, 620, 50, 45, 0);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12802', '3A', 5, 72, 'B', 1.32, 420, 40, 45, 0);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12802', '3E', 2, 83, 'M', 1.18, 350, 40, 45, 0);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12802', 'SL', 8, 72, 'S', 0.62, 165, 20, 30, 0);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12903', '1A', 1, 24, 'H', 3.15, 1050, 60, 75, 0);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12903', '2A', 2, 52, 'A', 1.88, 620, 50, 45, 0);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12903', '3A', 5, 72, 'B', 1.32, 420, 40, 45, 0);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12903', '3E', 2, 83, 'M', 1.18, 350, 40, 45, 0);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12903', 'SL', 8, 72, 'S', 0.62, 165, 20, 30, 0);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12904', '1A', 1, 24, 'H', 3.15, 1050, 60, 75, 0);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12904', '2A', 2, 52, 'A', 1.88, 620, 50, 45, 0);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12904', '3A', 5, 72, 'B', 1.32, 420, 40, 45, 0);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12904', '3E', 2, 83, 'M', 1.18, 350, 40, 45, 0);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12904', 'SL', 8, 72, 'S', 0.62, 165, 20, 30, 0);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12951', '1A', 2, 24, 'H', 3.55, 1200, 60, 75, 410);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12951', '2A', 4, 52, 'A', 2.15, 750, 50, 45, 320);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12951', '3A', 10, 72, 'B', 1.52, 500, 40, 45, 280);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12952', '1A', 2, 24, 'H', 3.55, 1200, 60, 75, 410);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12952', '2A', 4, 52, 'A', 2.15, 750, 50, 45, 320);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12952', '3A', 10, 72, 'B', 1.52, 500, 40, 45, 280);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12953', '1A', 2, 24, 'H', 3.55, 1200, 60, 75, 410);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12953', '2A', 4, 52, 'A', 2.15, 750, 50, 45, 320);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12953', '3A', 10, 72, 'B', 1.52, 500, 40, 45, 280);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12954', '1A', 2, 24, 'H', 3.55, 1200, 60, 75, 410);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12954', '2A', 4, 52, 'A', 2.15, 750, 50, 45, 320);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12954', '3A', 10, 72, 'B', 1.52, 500, 40, 45, 280);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12957', '1A', 2, 24, 'H', 3.55, 1200, 60, 75, 410);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12957', '2A', 4, 52, 'A', 2.15, 750, 50, 45, 320);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12957', '3A', 10, 72, 'B', 1.52, 500, 40, 45, 280);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12958', '1A', 2, 24, 'H', 3.55, 1200, 60, 75, 410);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12958', '2A', 4, 52, 'A', 2.15, 750, 50, 45, 320);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('12958', '3A', 10, 72, 'B', 1.52, 500, 40, 45, 280);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('20608', 'CC', 14, 78, 'C', 1.68, 420, 40, 45, 220);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('20608', 'EC', 2, 52, 'E', 3.15, 880, 60, 75, 310);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('22435', 'CC', 14, 78, 'C', 1.68, 420, 40, 45, 220);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('22435', 'EC', 2, 52, 'E', 3.15, 880, 60, 75, 310);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('22436', 'CC', 14, 78, 'C', 1.68, 420, 40, 45, 220);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('22436', 'EC', 2, 52, 'E', 3.15, 880, 60, 75, 310);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('22691', '1A', 2, 24, 'H', 3.55, 1200, 60, 75, 410);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('22691', '2A', 4, 52, 'A', 2.15, 750, 50, 45, 320);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('22691', '3A', 10, 72, 'B', 1.52, 500, 40, 45, 280);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('22692', '1A', 2, 24, 'H', 3.55, 1200, 60, 75, 410);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('22692', '2A', 4, 52, 'A', 2.15, 750, 50, 45, 320);
INSERT OR IGNORE INTO train_classes (train_number, class_code, coaches, seats_per_coach, coach_prefix, base_rate_per_km, min_fare, reservation_charge, superfast_charge, catering_charge) VALUES ('22692', '3A', 10, 72, 'B', 1.52, 500, 40, 45, 280);
INSERT OR IGNORE INTO alerts (id, title, message, severity, created_at) VALUES (1, 'Tarianis Irctc — Live Dynamic Cloud Mode', 'Powered by Cloudflare Pages Functions + Cloudflare D1 SQLite database. Simulated schedules, seat inventory, PNR status, and payments — not affiliated with official IRCTC.', 'warning', '2026-12-28T15:55:48.837Z');
INSERT OR IGNORE INTO alerts (id, title, message, severity, created_at) VALUES (2, 'Tatkal Booking Timings', 'In this demo simulator, Tatkal (TQ) and Premium Tatkal (PT) quotas are open anytime for testing fare surges and berth allocation rules.', 'info', '2026-12-28T15:55:48.837Z');
INSERT OR IGNORE INTO alerts (id, title, message, severity, created_at) VALUES (3, 'Sample PNRs Ready to Check', 'Try PNR 2849103852 (Confirmed), 4192837465 (RAC), or 6573829104 (Waitlisted) on the PNR Status tab.', 'success', '2026-12-28T15:55:48.837Z');
INSERT OR IGNORE INTO alerts (id, title, message, severity, created_at) VALUES (4, 'Special Vande Bharat Frequency', 'Train 22436/22435 NDLS-BSB Vande Bharat Express operates 6 days a week (except Thursday) with Executive Chair Car (EC) and Chair Car (CC).', 'info', '2026-12-28T15:55:48.837Z');
