# Tarianis Irctc — IRCTC-Style eTicketing Demo

A railway train search and reservation simulator inspired by the IRCTC Next-Generation eTicketing (`nget/train-search`) experience. Supports **dual mode**:

1. **Local Full-Stack Mode (`npm start`):** Node.js `node:http` + native `node:sqlite` (`data/railconnect.db`).
2. **Cloudflare Pages Static Mode (Auto-Deploy from GitHub):** Automatically switches to the browser-side `localStorage` adapter (`public/static-api.js` + `public/seed-data.js`) when no Node `/api/*` backend responds — every feature works live with zero server setup!

> **Disclaimer:** This is an educational demo simulator using mock schedules, simulated seat inventory, sample PNRs, and simulated payments. It is **not** affiliated with IRCTC or Indian Railways and does not process real money or travel bookings.

## Deploy Automatically on Cloudflare Pages (Dynamic Mode with D1 SQLite)

This repo includes **`functions/api/[[path]].js`** (Cloudflare Pages Functions) + **`functions/_seed.js`** + **`migrations/0001_init.sql`**.

1. Go to **Cloudflare Dashboard → Workers & Pages → Create → Pages → Connect to Git**.
2. Select **`Aryan772005/Reverse-Engineering-Irctc`**.
3. Use these build settings:
   - **Production branch:** `main`
   - **Framework preset:** `None`
   - **Build command:** *(leave empty)*
   - **Build output directory:** `public`
4. Click **Save and Deploy**.
5. To enable **Live Dynamic Mode** (shared cloud SQLite database across all visitors):
   - Go to **Workers & Pages → D1 SQL Database → Create** (name it e.g. `tarianis-irctc-db`).
   - Open your Pages project → **Settings → Bindings → Add → D1 database**.
   - Set **Variable name** to **`DB`** and select `tarianis-irctc-db`.
   - Click **Redeploy** (or push to `main`). On the very first request, `functions/api/[[path]].js` auto-creates all tables and seeds the 38 stations, 29 trains, demo user (`demo_user` / `demo1234`), and 3 sample PNRs automatically!
   - *(Optional CLI alternative: copy `wrangler.jsonc.example` to `wrangler.jsonc`, add your `database_id`, and run `npx wrangler d1 execute tarianis-irctc-db --remote --file=migrations/0001_init.sql`.)*

If `DB` is not bound yet, the frontend gracefully falls back to browser-local storage until you bind `DB` and redeploy.

## Features

- **Train Search (`train-search` landing & inline modify bar):** 38 major Indian Railways stations with keyboard-navigable autocomplete, swap button, journey date quick pills, 8 travel classes (`1A`, `EC`, `2A`, `3A`, `3E`, `CC`, `SL`, `2S`), and 6 quotas (`GN`, `TQ`, `PT`, `LD`, `SS`, `HP`).
- **Results, Filters & Live Availability:** Sidebar filters (journey class, train type, departure/arrival time buckets, available only), sorting, ± date strip, modular train cards with running-day dots, 6-day expandable availability calendar, and simulated waitlist confirmation probability.
- **Multi-Step Booking Flow:** Passenger details (up to 6, Master List 1-click fill, boarding station selector, berth & meal preferences, travel insurance), server-calculated fare breakup (base, reservation, superfast, Tatkal surge, catering, GST, convenience fee), simulated security check, and simulated payment gateway (`Demo UPI`, `Demo RailWallet`, `Demo Card`, `Demo Net Banking`).
- **Printable ERS e-Ticket:** Generates a unique 10-digit PNR with assigned coach/berth (or RAC/WL queue), QR code graphic, and print stylesheet.
- **PNR Status Enquiry:** Instant lookup for sample or newly booked PNRs.
- **Train Schedule & Charts / Coach Vacancy:** Full stop-by-stop route timeline and coach-wise vacant berth visualization.
- **My Bookings & Cancellation:** Full or partial passenger cancellation with slab-based refund calculation and automatic SQLite inventory restoration.
- **Demo Accounts & Master List:** Salted `scrypt` password hashing, HMAC-signed HTTP-only session cookie, saved frequent passengers CRUD.
- **Accessibility:** Live IST clock, `A- / A / A+` font scaling, and High Contrast toggle.

## Quick Start

Requires **Node.js 22.5+** (tested on Node.js v26 with native `node:sqlite`). Zero external npm dependencies needed.

```bash
npm start
```

Open [http://localhost:3000/](http://localhost:3000/) in your browser.

### Reset / Re-seed Database

```bash
node server/seed.js --force
```

## Demo Credentials & Sample PNRs

- **Username:** `demo_user`
- **Password:** `demo1234`
- **Sample PNRs:** `2849103852` (Confirmed), `4192837465` (RAC), `6573829104` (Waitlisted)

## Key REST API Endpoints

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/api/health` | Health check |
| `GET` | `/api/meta` | Classes, quotas, alerts, popular routes, sample PNRs |
| `GET` | `/api/stations?q=` | Station autocomplete |
| `GET` | `/api/trains?q=` | Train catalog search |
| `GET` | `/api/trains/search?from=&to=&date=&class=&quota=&flexible=` | Search trains with segment distance & fares |
| `GET` | `/api/trains/:number/schedule` | Full timetable & stops |
| `GET` | `/api/availability?train=&class=&from=&to=&date=&quota=&days=6` | Multi-day availability calendar |
| `GET` | `/api/charts/vacancy?train=&date=` | Coach-wise vacant berth estimate |
| `POST` | `/api/fare/quote` | Server-computed fare breakup |
| `GET` | `/api/pnr/:pnr` | PNR status lookup |
| `POST` | `/api/auth/register` / `/login` / `/logout` | Demo authentication |
| `GET` | `/api/auth/me` | Current signed-in user |
| `GET/POST/DELETE` | `/api/master-passengers` | Master List passenger CRUD |
| `GET/POST` | `/api/bookings` | List user bookings / create atomic booking |
| `POST` | `/api/bookings/:pnr/cancel` | Full or partial cancellation with refund & seat restore |
