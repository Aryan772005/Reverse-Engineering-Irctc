'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const DATA_DIR = path.join(__dirname, '..', 'data');
const DB_PATH = path.join(DATA_DIR, 'railconnect.db');

let dbInstance = null;

function getDb() {
  if (dbInstance) return dbInstance;
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  initSchema(db);
  dbInstance = db;
  return db;
}

function initSchema(db) {
  db.exec(`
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
  `);
}

function withTransaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch (_) {
      // ignore rollback errors
    }
    throw err;
  }
}

module.exports = { getDb, withTransaction, DB_PATH };
