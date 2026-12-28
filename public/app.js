'use strict';

(() => {
  // ===================================================================
  // Helpers & Safe Escaping
  // ===================================================================
  const esc = (str) => String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

  const formatINR = (n) => {
    if (window.GLOBAL_RAIL?.formatMoney) return window.GLOBAL_RAIL.formatMoney(n);
    const num = Number(n) || 0;
    return '₹' + num.toLocaleString('en-IN', { minimumFractionDigits: num % 1 === 0 ? 0 : 2, maximumFractionDigits: 2 });
  };

  const todayISO = (offset = 0) => {
    const d = new Date();
    d.setHours(12, 0, 0, 0);
    d.setDate(d.getDate() + offset);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };

  const addDays = (dateStr, offset) => {
    const d = new Date(`${dateStr}T12:00:00`);
    d.setDate(d.getDate() + offset);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };

  const fmtShortDate = (dateStr) => {
    if (!dateStr) return '';
    const d = new Date(`${dateStr}T12:00:00`);
    return d.toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short' });
  };

  const fmtLongDate = (dateStr) => {
    if (!dateStr) return '';
    const d = new Date(`${dateStr}T12:00:00`);
    return d.toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });
  };

  const DAY_LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

  const BERTH_PREFS = [
    { code: 'NP', label: 'No Preference' },
    { code: 'LB', label: 'Lower Berth' },
    { code: 'MB', label: 'Middle Berth' },
    { code: 'UB', label: 'Upper Berth' },
    { code: 'SL', label: 'Side Lower' },
    { code: 'SU', label: 'Side Upper' },
    { code: 'WS', label: 'Window Seat' },
  ];

  // ===================================================================
  // Global State
  // ===================================================================
  const state = {
    view: 'train-search', // train-search | results | booking | ticket | pnr-status | train-schedule | charts | my-bookings | profile
    user: null,
    meta: { classes: {}, quotas: {}, alerts: [], popularRoutes: [], samplePnrs: [] },
    stations: [],
    trainsCatalog: [],
    search: {
      from: 'NDLS',
      fromLabel: 'New Delhi - NDLS',
      to: 'MMCT',
      toLabel: 'Mumbai Central - MMCT',
      date: todayISO(1),
      class: 'ALL',
      quota: 'GN',
      flexible: false,
      availableOnly: false,
      pwdConcession: false,
      passConcession: false,
      roundTrip: false,
      returnDate: todayISO(4),
    },
    results: null,
    compareList: [], // train numbers (max 3)
    expandedExtras: {}, // `${trainNumber}` -> 'coach' | 'mm' | null
    liveStatusResult: null,
    boardStation: 'NDLS',
    tools: {
      calcDist: 1384,
      calcClass: '3A',
      calcQuota: 'GN',
      delayFare: 2200,
      delayMin: 45,
      co2Dist: 1384,
    },
    seatPickerCoach: 1,
    checkedInPnrs: new Set(),
    filters: {
      classes: new Set(),
      types: new Set(),
      depBuckets: new Set(),
      arrBuckets: new Set(),
      availableOnly: false,
      sortBy: 'dep-asc',
    },
    expandedCalendar: {}, // `${trainNumber}:${classCode}` -> { loading, data, selectedDate }
    selectedClassPerTrain: {}, // `${trainNumber}` -> classCode
    booking: null, // active multi-step booking context
    lastTicket: null,
    pnrResult: null,
    pnrError: null,
    scheduleResult: null,
    chartsResult: null,
    myBookings: [],
    myBookingsTab: 'upcoming',
    masterPassengers: [],
    fontScale: 1,
  };

  // ===================================================================
  // API Client (Dynamic: Cloudflare Workers/Pages D1 or Local Node SQLite;
  // falls back to browser storage only if no backend / D1 binding exists)
  // ===================================================================
  let useStaticApi = false;

  async function detectApiMode() {
    const badge = document.getElementById('runtimeModeLabel');
    try {
      const res = await fetch('/api/health', { credentials: 'same-origin' });
      const ct = res.headers.get('content-type') || '';
      if (res.ok && ct.includes('application/json')) {
        const health = await res.json().catch(() => ({}));
        if (badge) {
          badge.textContent = health.mode === 'cloudflare-d1'
            ? 'Mode: Live Dynamic Cloud (Cloudflare D1)'
            : 'Mode: Local Node.js + SQLite';
        }
        return;
      }
      if (res.status === 503 && ct.includes('application/json')) {
        const info = await res.json().catch(() => ({}));
        if (info.mode === 'missing-d1') {
          useStaticApi = true;
          if (badge) {
            badge.textContent = 'Mode: Browser Fallback (bind D1 database as DB in Settings -> Bindings to enable live sync)';
          }
          toast('D1 binding "DB" not found yet — using browser demo storage until you bind D1 in Cloudflare Settings.', 'info');
          return;
        }
      }
      useStaticApi = true;
    } catch {
      useStaticApi = true;
    }
    if (badge) {
      badge.textContent = 'Mode: Static Cloud (Browser Storage)';
    }
  }

  async function api(path, opts = {}) {
    if (useStaticApi && window.RC_STATIC_API) {
      return window.RC_STATIC_API.request(path, opts);
    }
    const res = await fetch(path, {
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
      ...opts,
    });
    const ct = res.headers.get('content-type') || '';
    if (!ct.includes('application/json') && window.RC_STATIC_API) {
      useStaticApi = true;
      return window.RC_STATIC_API.request(path, opts);
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || `Request failed (${res.status})`);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  function toast(msg, type = 'info') {
    const root = document.getElementById('toastRoot');
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.textContent = msg;
    root.appendChild(el);
    setTimeout(() => { el.remove(); }, 3600);
  }

  // ===================================================================
  // Clock & Accessibility Controls
  // ===================================================================
  function updateClock() {
    const el = document.getElementById('liveClock');
    if (!el) return;
    const now = new Date();
    const datePart = now.toLocaleDateString('en-IN', {
      timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric',
    }).replace(/ /g, '-');
    const timePart = now.toLocaleTimeString('en-IN', {
      timeZone: 'Asia/Kolkata', hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
    el.textContent = `${datePart} [${timePart}]`;
  }

  function applyFontScale(scale) {
    state.fontScale = Math.min(1.2, Math.max(0.88, scale));
    document.documentElement.style.setProperty('--font-scale', String(state.fontScale));
    document.getElementById('fontReset')?.classList.toggle('active', Math.abs(state.fontScale - 1) < 0.01);
  }

  // ===================================================================
  // Header & Navigation
  // ===================================================================
  function renderHeaderAuth() {
    const slot = document.getElementById('authSlot');
    if (!slot) return;
    if (state.user) {
      slot.innerHTML = `
        <button type="button" class="user-menu-btn" data-nav="profile" title="Profile & Master List">
          ${window.RC_ICONS.user}
          <span>${esc(state.user.full_name.split(' ')[0])}</span>
        </button>
        <button type="button" class="nav-link" id="logoutBtn">LOGOUT</button>
      `;
      document.getElementById('logoutBtn')?.addEventListener('click', async () => {
        await api('/api/auth/logout', { method: 'POST' });
        state.user = null;
        state.masterPassengers = [];
        state.myBookings = [];
        renderHeaderAuth();
        toast('Signed out successfully.', 'info');
        if (state.view === 'my-bookings' || state.view === 'profile') {
          navigate('train-search');
        }
      });
    } else {
      slot.innerHTML = `
        <button type="button" class="nav-link btn-login-nav" id="openLoginBtn">LOGIN</button>
        <button type="button" class="nav-link" id="openRegisterBtn">REGISTER</button>
      `;
      document.getElementById('openLoginBtn')?.addEventListener('click', () => openAuthModal('login'));
      document.getElementById('openRegisterBtn')?.addEventListener('click', () => openAuthModal('register'));
    }
  }

  function setActiveNav(view) {
    document.querySelectorAll('.main-nav .nav-link[data-nav]').forEach((btn) => {
      const target = btn.getAttribute('data-nav');
      const isMatch = target === view || (view === 'results' && target === 'train-search') || (view === 'booking' && target === 'train-search') || (view === 'ticket' && target === 'my-bookings');
      btn.classList.toggle('active', isMatch);
    });
  }

  async function navigate(view, opts = {}) {
    state.view = view;
    setActiveNav(view);
    window.scrollTo({ top: 0, behavior: 'instant' });

    if (view === 'my-bookings') {
      if (!state.user) {
        renderView();
        openAuthModal('login', () => navigate('my-bookings'));
        return;
      }
      await loadMyBookings();
    } else if (view === 'profile') {
      if (!state.user) {
        renderView();
        openAuthModal('login', () => navigate('profile'));
        return;
      }
      await loadMasterPassengers();
    } else if (view === 'pnr-status' && opts.pnr) {
      await lookupPnr(opts.pnr);
      return;
    } else if (view === 'train-schedule' && opts.trainNumber) {
      await lookupSchedule(opts.trainNumber);
      return;
    }

    renderView();
  }

  // ===================================================================
  // Station Autocomplete Widget
  // ===================================================================
  function attachStationAutocomplete(inputEl, listEl, onSelect) {
    let focusedIdx = -1;
    let currentMatches = [];

    const close = () => {
      listEl.innerHTML = '';
      listEl.classList.add('hidden');
      focusedIdx = -1;
    };

    const renderList = (matches) => {
      currentMatches = matches;
      focusedIdx = -1;
      if (!matches.length) {
        listEl.innerHTML = '<div class="autocomplete-item"><span class="muted">No matching stations found</span></div>';
        listEl.classList.remove('hidden');
        return;
      }
      listEl.innerHTML = matches.map((s, idx) => `
        <div class="autocomplete-item" data-idx="${idx}">
          <div>
            <strong>${esc(s.name)}</strong>
            <div class="ac-meta">${esc(s.city)}, ${esc(s.state)} (${esc(s.zone)})</div>
          </div>
          <span class="ac-code">${esc(s.code)}</span>
        </div>
      `).join('');
      listEl.classList.remove('hidden');
      listEl.querySelectorAll('.autocomplete-item[data-idx]').forEach((item) => {
        item.addEventListener('mousedown', (e) => {
          e.preventDefault();
          const st = currentMatches[Number(item.dataset.idx)];
          if (st) {
            onSelect(st);
            close();
          }
        });
      });
    };

    const query = () => {
      const val = inputEl.value.trim().toUpperCase();
      // Match code if user typed "Name - CODE"
      const dashCode = val.includes(' - ') ? val.split(' - ').pop().trim() : val;
      const matches = !dashCode
        ? state.stations.slice(0, 10)
        : state.stations
            .filter((s) =>
              s.code.includes(dashCode) ||
              s.name.toUpperCase().includes(dashCode) ||
              s.city.toUpperCase().includes(dashCode) ||
              s.state.toUpperCase().includes(dashCode)
            )
            .slice(0, 12);
      renderList(matches);
    };

    inputEl.addEventListener('focus', query);
    inputEl.addEventListener('input', query);
    inputEl.addEventListener('blur', () => setTimeout(close, 160));
    inputEl.addEventListener('keydown', (e) => {
      if (listEl.classList.contains('hidden')) return;
      const items = listEl.querySelectorAll('.autocomplete-item[data-idx]');
      if (!items.length) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        focusedIdx = (focusedIdx + 1) % items.length;
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        focusedIdx = (focusedIdx - 1 + items.length) % items.length;
      } else if (e.key === 'Enter' && focusedIdx >= 0) {
        e.preventDefault();
        const st = currentMatches[focusedIdx];
        if (st) {
          onSelect(st);
          close();
        }
        return;
      } else if (e.key === 'Escape') {
        close();
        return;
      } else {
        return;
      }
      items.forEach((it, i) => it.classList.toggle('focused', i === focusedIdx));
      items[focusedIdx]?.scrollIntoView({ block: 'nearest' });
    });
  }

  function resolveStationCode(labelOrCode) {
    const raw = String(labelOrCode || '').trim().toUpperCase();
    if (!raw) return '';
    if (raw.includes(' - ')) return raw.split(' - ').pop().trim();
    const exact = state.stations.find((s) => s.code === raw);
    if (exact) return exact.code;
    const partial = state.stations.find((s) => s.name.toUpperCase().includes(raw) || s.city.toUpperCase().includes(raw));
    return partial ? partial.code : raw;
  }

  function stationDisplayLabel(code) {
    const st = state.stations.find((s) => s.code === code);
    return st ? `${st.name} - ${st.code}` : code;
  }

  // ===================================================================
  // Search Action
  // ===================================================================
  async function runTrainSearch(override = {}) {
    state.search = { ...state.search, ...override };
    const { from, to, date, quota, flexible } = state.search;
    if (!from || !to) return toast('Please enter both From and To stations.', 'error');
    if (from === to) return toast('From and To stations cannot be the same.', 'error');
    if (!date) return toast('Please pick a journey date.', 'error');

    const root = document.getElementById('appRoot');
    root.innerHTML = `<div class="page-container"><div class="card"><div class="card-body empty-state"><h3>Searching trains from ${esc(from)} to ${esc(to)}…</h3><p class="muted">Checking schedules, running days, and live demo inventory.</p></div></div></div>`;

    try {
      const params = new URLSearchParams({
        from,
        to,
        date,
        class: state.search.class || 'ALL',
        quota: quota || 'GN',
        flexible: flexible ? '1' : '0',
      });
      const data = await api(`/api/trains/search?${params.toString()}`);
      state.results = data;
      state.expandedCalendar = {};
      state.filters.availableOnly = Boolean(state.search.availableOnly);
      state.filters.classes = new Set();
      state.filters.types = new Set();
      state.filters.depBuckets = new Set();
      state.filters.arrBuckets = new Set();
      state.selectedClassPerTrain = {};
      for (const t of data.trains) {
        if (t.classes[0]) state.selectedClassPerTrain[t.number] = t.classes[0].classCode;
      }
      state.view = 'results';
      setActiveNav('results');
      renderView();
    } catch (err) {
      toast(err.message, 'error');
      navigate('train-search');
    }
  }

  // ===================================================================
  // View Router
  // ===================================================================
  function renderView() {
    const root = document.getElementById('appRoot');
    if (!root) return;
    if (state.view !== 'results') document.getElementById('compareDock')?.remove();
    switch (state.view) {
      case 'results':
        renderResultsView(root);
        break;
      case 'booking':
        renderBookingView(root);
        break;
      case 'ticket':
        renderTicketView(root);
        break;
      case 'pnr-status':
        renderPnrView(root);
        break;
      case 'train-schedule':
        renderScheduleView(root);
        break;
      case 'charts':
        renderChartsView(root);
        break;
      case 'live-status':
        renderLiveStatusView(root);
        break;
      case 'station-board':
        renderStationBoardView(root);
        break;
      case 'tools':
        renderToolsView(root);
        break;
      case 'my-bookings':
        renderMyBookingsView(root);
        break;
      case 'profile':
        renderProfileView(root);
        break;
      case 'train-search':
      default:
        renderHomeView(root);
        break;
    }
  }

  // ===================================================================
  // 1. HOME / TRAIN SEARCH VIEW
  // ===================================================================
  function renderHomeView(root) {
    const classOpts = [
      ['ALL', 'All Classes'],
      ...Object.entries(state.meta.classes || {}).map(([k, v]) => [k, v.label]),
    ];
    const quotaOpts = Object.entries(state.meta.quotas || {}).map(([k, v]) => [k, v.label]);
    const latestAlert = state.meta.alerts?.[0];
    const tickerItems = (state.trainsCatalog.slice(0, 8)).map((t) => {
      const d = Math.round(window.GLOBAL_RAIL.detHash(`tk:${t.number}`) * 14);
      return `<span><strong>${esc(t.number)}</strong> ${esc(t.name)} (${esc(t.origin)}→${esc(t.destination)}) • <span style="color:${d <= 3 ? '#4ade80' : '#fb923c'}">${d <= 3 ? 'ON TIME' : `+${d}m`}</span></span>`;
    }).join('');
    const trending = [
      { from: 'NDLS', to: 'MMCT', tag: 'Rajdhani', fare: 2580, demand: 88, dur: '15h 40m' },
      { from: 'NDLS', to: 'BSB', tag: 'Vande Bharat', fare: 1790, demand: 92, dur: '08h 00m' },
      { from: 'NDLS', to: 'HWH', tag: 'Rajdhani', fare: 2680, demand: 84, dur: '17h 05m' },
      { from: 'NDLS', to: 'BPL', tag: 'Shatabdi', fare: 1620, demand: 66, dur: '08h 40m' },
      { from: 'MMCT', to: 'ADI', tag: 'Shatabdi', fare: 1210, demand: 72, dur: '06h 20m' },
      { from: 'MAS', to: 'SBC', tag: 'Vande Bharat', fare: 1095, demand: 78, dur: '04h 30m' },
      { from: 'NDLS', to: 'MAS', tag: 'Superfast', fare: 2150, demand: 81, dur: '33h 10m' },
      { from: 'NDLS', to: 'SBC', tag: 'Rajdhani', fare: 3320, demand: 76, dur: '33h 30m' },
    ];

    root.innerHTML = `
      <div class="live-ticker">
        <div class="ticker-inner">
          <span class="ticker-label">● LIVE NETWORK</span>
          <div class="ticker-track">${tickerItems}${tickerItems}</div>
        </div>
      </div>

      <section class="hero-banner">
        <div class="hero-grid">
          <div class="booking-card">
            <div class="booking-card-top-links">
              <button type="button" id="heroPnrBtn">PNR STATUS</button>
              <button type="button" id="heroChartsBtn">CHARTS / VACANCY</button>
            </div>
            <div class="booking-card-body">
              <h1>BOOK TICKET <span class="badge-global in">Global Rail v2</span></h1>
              <form id="homeSearchForm" class="search-form-grid" autocomplete="off">
                <div class="station-pair">
                  <div class="field">
                    <label for="fromInput">From Station</label>
                    <input id="fromInput" class="input" type="text" value="${esc(state.search.fromLabel)}" placeholder="Enter origin city or code" required />
                    <div id="fromAC" class="autocomplete-list hidden"></div>
                  </div>
                  <button type="button" class="swap-btn" id="swapBtn" title="Swap From & To">${window.RC_ICONS.swap}</button>
                  <div class="field">
                    <label for="toInput">To Station</label>
                    <input id="toInput" class="input" type="text" value="${esc(state.search.toLabel)}" placeholder="Enter destination city or code" required />
                    <div id="toAC" class="autocomplete-list hidden"></div>
                  </div>
                </div>

                <div class="field">
                  <label for="journeyDate">Journey Date</label>
                  <input id="journeyDate" class="input" type="date" value="${esc(state.search.date)}" min="${todayISO(0)}" max="${todayISO(60)}" required />
                  <div class="quick-dates">
                    <button type="button" class="quick-date-pill" data-offset="0">Today</button>
                    <button type="button" class="quick-date-pill" data-offset="1">Tomorrow</button>
                    <button type="button" class="quick-date-pill" data-offset="3">+3 Days</button>
                  </div>
                </div>

                <div class="field">
                  <label for="journeyClass">All Classes</label>
                  <select id="journeyClass" class="select">
                    ${classOpts.map(([k, lbl]) => `<option value="${esc(k)}" ${state.search.class === k ? 'selected' : ''}>${esc(lbl)}</option>`).join('')}
                  </select>
                </div>

                <div class="field">
                  <label for="journeyQuota">Quota</label>
                  <select id="journeyQuota" class="select">
                    ${quotaOpts.map(([k, lbl]) => `<option value="${esc(k)}" ${state.search.quota === k ? 'selected' : ''}>${esc(lbl)} (${esc(k)})</option>`).join('')}
                  </select>
                </div>

                <div class="field">
                  <label for="returnDate">Return Date <span class="muted" style="font-size:.66rem">(Optional)</span></label>
                  <input id="returnDate" class="input" type="date" value="${state.search.roundTrip ? esc(state.search.returnDate) : ''}" min="${todayISO(0)}" max="${todayISO(60)}" />
                </div>

                <div class="checkbox-grid">
                  <label class="check-item"><input type="checkbox" id="chkPwd" ${state.search.pwdConcession ? 'checked' : ''} /> Person With Disability Concession</label>
                  <label class="check-item"><input type="checkbox" id="chkFlex" ${state.search.flexible ? 'checked' : ''} /> Flexible With Date</label>
                  <label class="check-item"><input type="checkbox" id="chkAvail" ${state.search.availableOnly ? 'checked' : ''} /> Train with Available Berth</label>
                  <label class="check-item"><input type="checkbox" id="chkPass" ${state.search.passConcession ? 'checked' : ''} /> Railway Pass Concession</label>
                </div>

                <div class="search-actions">
                  <button type="submit" class="btn btn-primary btn-lg">${window.RC_ICONS.search} Search Trains</button>
                  <button type="button" class="btn btn-outline" id="tryDemoBtn">Quick Demo</button>
                </div>
              </form>
            </div>
          </div>

          <div class="hero-right">
            <h2>TARIANIS DEMO RAILWAY</h2>
            <p class="hero-tagline">India + Japan + Europe + Switzerland + China Rail UX Combined</p>
            <div class="hero-illustration">
              <div style="font-weight:700;font-size:.9rem;margin-bottom:4px;color:#ffd5b8;">Popular Simulated Routes</div>
              <div style="font-size:.82rem;color:#dce5f8;">Explore live schedules, coach layouts, SplitSave savings, CO₂ footprint, seat maps &amp; electronic departure boards.</div>
              <div class="hero-route-chips">
                ${(state.meta.popularRoutes || []).map((r) => `
                  <button type="button" class="route-chip" data-route="${esc(r.from)}:${esc(r.to)}">${esc(r.from)} → ${esc(r.to)}</button>
                `).join('')}
              </div>
              <div style="margin-top:14px;padding-top:12px;border-top:1px solid rgba(255,255,255,.2);font-size:.8rem;color:#e8eefc;">
                <strong>Sample PNRs:</strong>
                ${(state.meta.samplePnrs || []).map((p) => `<button type="button" class="route-chip" style="padding:3px 9px;font-size:.74rem;margin-left:4px" data-pnr="${esc(p)}">${esc(p)}</button>`).join('')}
              </div>
            </div>
          </div>
        </div>
      </section>

      <section class="section-wrap">
        <div class="kpi-strip">
          <div class="kpi-card"><div class="kpi-val">${state.stations.length || 38}</div><div class="kpi-lbl">Connected Stations</div></div>
          <div class="kpi-card accent"><div class="kpi-val">${state.trainsCatalog.length || 29}</div><div class="kpi-lbl">Active Express Trains</div></div>
          <div class="kpi-card green"><div class="kpi-val">94.2%</div><div class="kpi-lbl">Simulated On-Time Index</div></div>
          <div class="kpi-card"><div class="kpi-val">88%</div><div class="kpi-lbl">Lower CO₂ vs Flying</div></div>
          <div class="kpi-card accent"><div class="kpi-val">6</div><div class="kpi-lbl">Global Rail UX Engines</div></div>
        </div>

        ${latestAlert ? `
          <div class="alert-strip">
            <div><strong>${esc(latestAlert.title)}:</strong> ${esc(latestAlert.message)}</div>
            <button type="button" class="btn btn-sm btn-outline" id="viewAllAlertsBtn">View All Alerts</button>
          </div>
        ` : ''}

        <h2 class="section-title mt-16">Global Rail Innovations Built Into Tarianis Demo Railway</h2>
        <div class="global-matrix">
          <div class="gm-card">
            <div>
              <div class="gm-head"><h3 class="gm-title">Interactive Coach Seat Map</h3><span class="badge-global jp">Japan SmartEX</span></div>
              <p class="gm-desc mt-8">Tap exact berths or seats on a visual coach layout with Quiet Zone, Power Socket, Table, Forward-Facing &amp; Luggage markers during booking.</p>
            </div>
            <button type="button" class="btn btn-outline btn-sm" id="gmSeatBtn">Try in Train Search →</button>
          </div>
          <div class="gm-card">
            <div>
              <div class="gm-head"><h3 class="gm-title">Coach Composition &amp; Live Status</h3><span class="badge-global de">Germany DB</span></div>
              <p class="gm-desc mt-8">Graphical <em>Wagenstandsanzeiger</em> showing exact platform coach order, Quiet cars, Dining car, plus real-time speed &amp; delay tracking + Komfort Check-In.</p>
            </div>
            <button type="button" class="btn btn-outline btn-sm" data-nav="live-status">Open Live Status →</button>
          </div>
          <div class="gm-card">
            <div>
              <div class="gm-head"><h3 class="gm-title">SplitSave, Crowding &amp; Delay Repay</h3><span class="badge-global uk">UK Trainline / LNER</span></div>
              <p class="gm-desc mt-8">Smart split-ticket savings badges, coach busyness bars, multi-currency switcher (INR/USD/EUR/GBP/JPY), and automatic Delay Repay calculator.</p>
            </div>
            <button type="button" class="btn btn-outline btn-sm" data-nav="tools">Open Fare &amp; Repay Tools →</button>
          </div>
          <div class="gm-card">
            <div>
              <div class="gm-head"><h3 class="gm-title">Multimodal &amp; CO₂ Footprint</h3><span class="badge-global ch">Switzerland SBB</span></div>
              <p class="gm-desc mt-8">First/last-mile Metro, Cab, Ferry &amp; Bus transfer info for major stations plus per-train CO₂ savings comparison vs flights and cars.</p>
            </div>
            <button type="button" class="btn btn-outline btn-sm" data-nav="tools">Compare CO₂ Impact →</button>
          </div>
          <div class="gm-card">
            <div>
              <div class="gm-head"><h3 class="gm-title">Seat Letter Grid &amp; Auto-Queue</h3><span class="badge-global cn">China 12306</span></div>
              <p class="gm-desc mt-8">Fast Window (A/F), Aisle (C/D), Middle (B) preference selector, peak demand meters on corridors, and simulated auto-waitlist backup queue.</p>
            </div>
            <button type="button" class="btn btn-outline btn-sm" data-nav="station-board">View Departure Board →</button>
          </div>
          <div class="gm-card">
            <div>
              <div class="gm-head"><h3 class="gm-title">Quotas, RAC/WL &amp; ERS e-Ticket</h3><span class="badge-global in">India Style</span></div>
              <p class="gm-desc mt-8">Full General/Tatkal/Premium Tatkal/Ladies/Senior/Divyaang quotas, waitlist confirmation probability, Master List autofill, e-Catering &amp; printable ERS slip.</p>
            </div>
            <button type="button" class="btn btn-outline btn-sm" data-nav="pnr-status">Check Sample PNR →</button>
          </div>
        </div>

        <h2 class="section-title mt-16">Trending Corridors &amp; Demand Meter</h2>
        <div class="corridor-grid">
          ${trending.map((c) => {
            const color = c.demand > 85 ? '#ef4444' : (c.demand > 72 ? '#f59e0b' : '#22c55e');
            return `
              <div class="corridor-card" data-route="${esc(c.from)}:${esc(c.to)}">
                <div class="corridor-top">
                  <span>${esc(c.from)} → ${esc(c.to)}</span>
                  <span class="corridor-price">from ${formatINR(c.fare)}</span>
                </div>
                <div class="muted mt-8">${esc(c.tag)} • ${esc(c.dur)} • Demand: <strong>${c.demand}%</strong></div>
                <div class="demand-bar"><span style="width:${c.demand}%;background:${color}"></span></div>
              </div>
            `;
          }).join('')}
        </div>

        <h2 class="section-title mt-16">All Rail Services</h2>
        <div class="services-grid">
          <div class="service-tile" data-service="live">
            <div class="service-icon">${window.RC_ICONS.trainLg}</div>
            <h3>Live Train Status</h3>
            <p>Track train speed, current halt &amp; simulated delay.</p>
          </div>
          <div class="service-tile" data-service="board">
            <div class="service-icon">${window.RC_ICONS.board}</div>
            <h3>Station Board</h3>
            <p>Electronic LED departures &amp; platform board.</p>
          </div>
          <div class="service-tile" data-service="pnr">
            <div class="service-icon">${window.RC_ICONS.ticket}</div>
            <h3>PNR Status</h3>
            <p>Check booking, berth &amp; confirmation probability.</p>
          </div>
          <div class="service-tile" data-service="schedule">
            <div class="service-icon">${window.RC_ICONS.calendarLg}</div>
            <h3>Train Schedule</h3>
            <p>Stop-by-stop route timeline &amp; platforms.</p>
          </div>
          <div class="service-tile" data-service="charts">
            <div class="service-icon">${window.RC_ICONS.chart}</div>
            <h3>Charts / Vacancy</h3>
            <p>Coach-wise vacant berth bars by class.</p>
          </div>
          <div class="service-tile" data-service="tools">
            <div class="service-icon">${window.RC_ICONS.calc}</div>
            <h3>Fare &amp; Delay Repay</h3>
            <p>Estimate fare, GST, CO₂ &amp; delay compensation.</p>
          </div>
          <div class="service-tile" data-service="bookings">
            <div class="service-icon">${window.RC_ICONS.receipt}</div>
            <h3>My Bookings</h3>
            <p>ERS e-Tickets, Komfort Check-In &amp; refunds.</p>
          </div>
          <div class="service-tile" data-service="profile">
            <div class="service-icon">${window.RC_ICONS.usersLg}</div>
            <h3>Master List</h3>
            <p>Frequent travelers &amp; Demo RailWallet.</p>
          </div>
        </div>
      </section>
    `;

    // Wire events
    const fromInput = document.getElementById('fromInput');
    const toInput = document.getElementById('toInput');
    attachStationAutocomplete(fromInput, document.getElementById('fromAC'), (st) => {
      state.search.from = st.code;
      state.search.fromLabel = `${st.name} - ${st.code}`;
      fromInput.value = state.search.fromLabel;
    });
    attachStationAutocomplete(toInput, document.getElementById('toAC'), (st) => {
      state.search.to = st.code;
      state.search.toLabel = `${st.name} - ${st.code}`;
      toInput.value = state.search.toLabel;
    });

    document.getElementById('swapBtn').addEventListener('click', () => {
      const f = state.search.from;
      const fl = fromInput.value;
      state.search.from = state.search.to;
      state.search.fromLabel = toInput.value;
      state.search.to = f;
      state.search.toLabel = fl;
      fromInput.value = state.search.fromLabel;
      toInput.value = state.search.toLabel;
    });

    root.querySelectorAll('.quick-date-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        const dt = todayISO(Number(btn.dataset.offset));
        document.getElementById('journeyDate').value = dt;
        state.search.date = dt;
      });
    });

    document.getElementById('homeSearchForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const from = resolveStationCode(fromInput.value);
      const to = resolveStationCode(toInput.value);
      const date = document.getElementById('journeyDate').value;
      const returnDate = document.getElementById('returnDate').value;
      const travelClass = document.getElementById('journeyClass').value;
      const pwd = document.getElementById('chkPwd').checked;
      const quota = pwd ? 'HP' : document.getElementById('journeyQuota').value;
      runTrainSearch({
        from,
        fromLabel: stationDisplayLabel(from),
        to,
        toLabel: stationDisplayLabel(to),
        date,
        roundTrip: Boolean(returnDate),
        returnDate: returnDate || date,
        class: travelClass,
        quota,
        flexible: document.getElementById('chkFlex').checked,
        availableOnly: document.getElementById('chkAvail').checked,
        pwdConcession: pwd,
        passConcession: document.getElementById('chkPass').checked,
      });
    });

    const quickDemo = () => runTrainSearch({
      from: 'NDLS', fromLabel: stationDisplayLabel('NDLS'),
      to: 'MMCT', toLabel: stationDisplayLabel('MMCT'),
      date: todayISO(1), class: 'ALL', quota: 'GN', flexible: true,
    });
    document.getElementById('tryDemoBtn').addEventListener('click', quickDemo);
    document.getElementById('gmSeatBtn')?.addEventListener('click', quickDemo);

    document.getElementById('heroPnrBtn').addEventListener('click', () => navigate('pnr-status'));
    document.getElementById('heroChartsBtn').addEventListener('click', () => navigate('charts'));
    document.getElementById('viewAllAlertsBtn')?.addEventListener('click', openAlertsModal);

    root.querySelectorAll('[data-route]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [from, to] = btn.dataset.route.split(':');
        runTrainSearch({
          from, fromLabel: stationDisplayLabel(from),
          to, toLabel: stationDisplayLabel(to),
          date: todayISO(1), class: 'ALL', flexible: true,
        });
      });
    });

    root.querySelectorAll('[data-pnr]').forEach((btn) => {
      btn.addEventListener('click', () => navigate('pnr-status', { pnr: btn.dataset.pnr }));
    });

    root.querySelectorAll('[data-service]').forEach((tile) => {
      tile.addEventListener('click', () => {
        const map = {
          live: 'live-status', board: 'station-board', pnr: 'pnr-status',
          schedule: 'train-schedule', charts: 'charts', tools: 'tools',
          bookings: 'my-bookings', profile: 'profile',
        };
        navigate(map[tile.dataset.service] || 'train-search');
      });
    });
  }

  // ===================================================================
  // 2. SEARCH RESULTS VIEW (Inline Modify + Filters + Train Cards)
  // ===================================================================
  function getFilteredSortedTrains() {
    const trains = state.results?.trains || [];
    const f = state.filters;

    const filtered = trains.filter((t) => {
      if (f.types.size > 0 && !f.types.has(t.type)) return false;
      if (f.depBuckets.size > 0 && !f.depBuckets.has(t.departureBucket)) return false;
      if (f.arrBuckets.size > 0 && !f.arrBuckets.has(t.arrivalBucket)) return false;
      if (f.classes.size > 0 && !t.classes.some((c) => f.classes.has(c.classCode))) return false;
      if (f.availableOnly && !t.classes.some((c) => c.availability.bucket === 'available')) return false;
      return true;
    });

    const minFare = (t) => Math.min(...t.classes.map((c) => c.fare));
    return [...filtered].sort((a, b) => {
      switch (f.sortBy) {
        case 'dep-desc': return b.from.departureTime.localeCompare(a.from.departureTime);
        case 'dur-asc': return a.durationMin - b.durationMin;
        case 'arr-asc': return a.to.arrivalTime.localeCompare(b.to.arrivalTime);
        case 'fare-asc': return minFare(a) - minFare(b);
        case 'name-asc': return a.name.localeCompare(b.name);
        case 'dep-asc':
        default: return a.from.departureTime.localeCompare(b.from.departureTime);
      }
    });
  }

  function renderResultsView(root) {
    const data = state.results;
    if (!data) return navigate('train-search');

    const allTrains = data.trains || [];
    const shownTrains = getFilteredSortedTrains();
    const classCodes = ['1A', 'EC', '2A', '3A', '3E', 'CC', 'SL', '2S'];
    const presentTypes = [...new Set(allTrains.map((t) => t.type))];
    const quotaOpts = Object.entries(state.meta.quotas || {}).map(([k, v]) => [k, v.label]);
    const classOpts = [['ALL', 'All Classes'], ...Object.entries(state.meta.classes || {}).map(([k, v]) => [k, v.label])];

    // Date strip (-2 to +4 around current search date, clamped to >= today)
    const dateStrip = [];
    for (let i = -2; i <= 4; i++) {
      const dt = addDays(state.search.date, i);
      if (dt < todayISO(0)) continue;
      dateStrip.push(dt);
    }

    root.innerHTML = `
      <div class="modify-bar">
        <form id="modifyForm" class="modify-bar-inner" autocomplete="off">
          <div class="field">
            <label for="modFrom">From</label>
            <input id="modFrom" class="input" value="${esc(stationDisplayLabel(state.search.from))}" />
            <div id="modFromAC" class="autocomplete-list hidden"></div>
          </div>
          <button type="button" class="swap-btn" id="modSwap" title="Swap stations">${window.RC_ICONS.swap}</button>
          <div class="field">
            <label for="modTo">To</label>
            <input id="modTo" class="input" value="${esc(stationDisplayLabel(state.search.to))}" />
            <div id="modToAC" class="autocomplete-list hidden"></div>
          </div>
          <div class="field">
            <label for="modDate">Date</label>
            <input id="modDate" class="input" type="date" value="${esc(state.search.date)}" min="${todayISO(0)}" max="${todayISO(60)}" />
          </div>
          <div class="field">
            <label for="modClass">Class</label>
            <select id="modClass" class="select">
              ${classOpts.map(([k, lbl]) => `<option value="${esc(k)}" ${state.search.class === k ? 'selected' : ''}>${esc(k === 'ALL' ? 'All Classes' : k)}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label for="modQuota">Quota</label>
            <select id="modQuota" class="select">
              ${quotaOpts.map(([k, lbl]) => `<option value="${esc(k)}" ${state.search.quota === k ? 'selected' : ''}>${esc(lbl)}</option>`).join('')}
            </select>
          </div>
          <button type="submit" class="btn btn-primary">Modify Search</button>
        </form>
      </div>

      <div class="results-shell">
        <aside class="filters-card">
          <div class="filters-header">
            <h3>REFINE RESULTS</h3>
            <button type="button" class="btn btn-ghost btn-sm" id="resetFiltersBtn">Reset</button>
          </div>
          <div class="filter-group">
            <h4>Availability</h4>
            <label class="check-item">
              <input type="checkbox" id="fltAvailOnly" ${state.filters.availableOnly ? 'checked' : ''} />
              Show Available Only
            </label>
          </div>
          <div class="filter-group">
            <h4>Journey Class</h4>
            <div class="filter-options">
              ${classCodes.map((cc) => `
                <label class="check-item">
                  <input type="checkbox" data-flt-class="${cc}" ${state.filters.classes.has(cc) ? 'checked' : ''} />
                  ${esc(state.meta.classes[cc]?.label || cc)}
                </label>
              `).join('')}
            </div>
          </div>
          <div class="filter-group">
            <h4>Train Type</h4>
            <div class="filter-options">
              ${presentTypes.length ? presentTypes.map((tp) => `
                <label class="check-item">
                  <input type="checkbox" data-flt-type="${esc(tp)}" ${state.filters.types.has(tp) ? 'checked' : ''} />
                  ${esc(tp)}
                </label>
              `).join('') : '<span class="muted">No train types</span>'}
            </div>
          </div>
          <div class="filter-group">
            <h4>Departure Time</h4>
            <div class="time-grid">
              ${[['00-06', '00:00 - 06:00', 'Early Morning'], ['06-12', '06:00 - 12:00', 'Morning'], ['12-18', '12:00 - 18:00', 'Mid Day'], ['18-24', '18:00 - 24:00', 'Night']].map(([k, rng, lbl]) => `
                <button type="button" class="time-chip ${state.filters.depBuckets.has(k) ? 'active' : ''}" data-dep-bucket="${k}">
                  <div>${rng}</div><div style="font-weight:400;opacity:.85">${lbl}</div>
                </button>
              `).join('')}
            </div>
          </div>
          <div class="filter-group">
            <h4>Arrival Time</h4>
            <div class="time-grid">
              ${[['00-06', '00:00 - 06:00', 'Early Morning'], ['06-12', '06:00 - 12:00', 'Morning'], ['12-18', '12:00 - 18:00', 'Mid Day'], ['18-24', '18:00 - 24:00', 'Night']].map(([k, rng, lbl]) => `
                <button type="button" class="time-chip ${state.filters.arrBuckets.has(k) ? 'active' : ''}" data-arr-bucket="${k}">
                  <div>${rng}</div><div style="font-weight:400;opacity:.85">${lbl}</div>
                </button>
              `).join('')}
            </div>
          </div>
        </aside>

        <section>
          <div class="results-summary">
            <div>
              <h2>${shownTrains.length} Result${shownTrains.length === 1 ? '' : 's'} for <strong>${esc(data.fromStation.code)}</strong> → <strong>${esc(data.toStation.code)}</strong> | ${esc(fmtLongDate(data.query.date))}</h2>
              <div class="muted">${esc(data.fromStation.name)} to ${esc(data.toStation.name)} • Quota: <strong>${esc(state.meta.quotas[data.query.quota]?.label || data.query.quota)}</strong></div>
            </div>
            <div class="sort-bar">
              <label for="sortSelect"><strong>Sort By:</strong></label>
              <select id="sortSelect" class="select" style="width:auto;padding:6px 10px;">
                <option value="dep-asc" ${state.filters.sortBy === 'dep-asc' ? 'selected' : ''}>Departure Earliest</option>
                <option value="dep-desc" ${state.filters.sortBy === 'dep-desc' ? 'selected' : ''}>Departure Latest</option>
                <option value="dur-asc" ${state.filters.sortBy === 'dur-asc' ? 'selected' : ''}>Duration Fastest</option>
                <option value="arr-asc" ${state.filters.sortBy === 'arr-asc' ? 'selected' : ''}>Arrival Earliest</option>
                <option value="fare-asc" ${state.filters.sortBy === 'fare-asc' ? 'selected' : ''}>Fare Low → High</option>
                <option value="name-asc" ${state.filters.sortBy === 'name-asc' ? 'selected' : ''}>Train Name</option>
              </select>
            </div>
          </div>

          <div class="date-strip">
            ${dateStrip.map((dt) => `
              <button type="button" class="date-pill ${dt === data.query.date ? 'active' : ''}" data-jump-date="${dt}">
                ${esc(fmtShortDate(dt))}
              </button>
            `).join('')}
          </div>

          ${shownTrains.length ? shownTrains.map((t) => renderTrainCard(t, data)).join('') : `
            <div class="card">
              <div class="card-body empty-state">
                <h3>No matching trains found</h3>
                <p>Try resetting filters, enabling "Flexible With Date", or selecting a major corridor like <strong>NDLS → MMCT</strong> or <strong>NDLS → HWH</strong>.</p>
                <div class="chip-row" style="justify-content:center;margin-top:12px;">
                  <button type="button" class="chip" id="resetEmptyBtn">Reset Filters</button>
                  <button type="button" class="chip" id="tryFlexBtn">Include Flexible Dates</button>
                </div>
              </div>
            </div>
          `}
        </section>
      </div>
    `;

    // Wire modify search bar
    const modFrom = document.getElementById('modFrom');
    const modTo = document.getElementById('modTo');
    attachStationAutocomplete(modFrom, document.getElementById('modFromAC'), (st) => {
      modFrom.value = `${st.name} - ${st.code}`;
    });
    attachStationAutocomplete(modTo, document.getElementById('modToAC'), (st) => {
      modTo.value = `${st.name} - ${st.code}`;
    });
    document.getElementById('modSwap').addEventListener('click', () => {
      const tmp = modFrom.value;
      modFrom.value = modTo.value;
      modTo.value = tmp;
    });
    document.getElementById('modifyForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const from = resolveStationCode(modFrom.value);
      const to = resolveStationCode(modTo.value);
      runTrainSearch({
        from,
        fromLabel: stationDisplayLabel(from),
        to,
        toLabel: stationDisplayLabel(to),
        date: document.getElementById('modDate').value,
        class: document.getElementById('modClass').value,
        quota: document.getElementById('modQuota').value,
      });
    });

    // Filters & sorting
    document.getElementById('fltAvailOnly').addEventListener('change', (e) => {
      state.filters.availableOnly = e.target.checked;
      renderResultsView(root);
    });
    document.getElementById('resetFiltersBtn').addEventListener('click', () => {
      state.filters.classes.clear();
      state.filters.types.clear();
      state.filters.depBuckets.clear();
      state.filters.arrBuckets.clear();
      state.filters.availableOnly = false;
      renderResultsView(root);
    });
    document.getElementById('resetEmptyBtn')?.addEventListener('click', () => {
      state.filters.classes.clear();
      state.filters.types.clear();
      state.filters.depBuckets.clear();
      state.filters.arrBuckets.clear();
      state.filters.availableOnly = false;
      renderResultsView(root);
    });
    document.getElementById('tryFlexBtn')?.addEventListener('click', () => {
      runTrainSearch({ flexible: true });
    });
    document.getElementById('sortSelect').addEventListener('change', (e) => {
      state.filters.sortBy = e.target.value;
      renderResultsView(root);
    });
    root.querySelectorAll('[data-flt-class]').forEach((chk) => {
      chk.addEventListener('change', () => {
        if (chk.checked) state.filters.classes.add(chk.dataset.fltClass);
        else state.filters.classes.delete(chk.dataset.fltClass);
        renderResultsView(root);
      });
    });
    root.querySelectorAll('[data-flt-type]').forEach((chk) => {
      chk.addEventListener('change', () => {
        if (chk.checked) state.filters.types.add(chk.dataset.fltType);
        else state.filters.types.delete(chk.dataset.fltType);
        renderResultsView(root);
      });
    });
    root.querySelectorAll('[data-dep-bucket]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const k = btn.dataset.depBucket;
        if (state.filters.depBuckets.has(k)) state.filters.depBuckets.delete(k);
        else state.filters.depBuckets.add(k);
        renderResultsView(root);
      });
    });
    root.querySelectorAll('[data-arr-bucket]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const k = btn.dataset.arrBucket;
        if (state.filters.arrBuckets.has(k)) state.filters.arrBuckets.delete(k);
        else state.filters.arrBuckets.add(k);
        renderResultsView(root);
      });
    });
    root.querySelectorAll('[data-jump-date]').forEach((btn) => {
      btn.addEventListener('click', () => runTrainSearch({ date: btn.dataset.jumpDate }));
    });

    // Train Card interactions
    root.querySelectorAll('[data-select-class]').forEach((el) => {
      el.addEventListener('click', async () => {
        const [trainNum, clsCode] = el.dataset.selectClass.split(':');
        state.selectedClassPerTrain[trainNum] = clsCode;
        const key = `${trainNum}:${clsCode}`;
        state.expandedCalendar[key] = { loading: true, data: null, selectedDate: data.query.date };
        renderResultsView(root);
        try {
          const cal = await api(`/api/availability?train=${trainNum}&class=${clsCode}&from=${data.query.from}&to=${data.query.to}&date=${data.query.date}&quota=${data.query.quota}&days=6`);
          state.expandedCalendar[key] = { loading: false, data: cal, selectedDate: data.query.date };
          renderResultsView(root);
        } catch (err) {
          toast(err.message, 'error');
        }
      });
    });

    root.querySelectorAll('[data-cal-pick]').forEach((el) => {
      el.addEventListener('click', () => {
        if (el.classList.contains('disabled')) return;
        const [trainNum, clsCode, dt] = el.dataset.calPick.split(':');
        const key = `${trainNum}:${clsCode}`;
        if (state.expandedCalendar[key]) {
          state.expandedCalendar[key].selectedDate = dt;
          renderResultsView(root);
        }
      });
    });

    root.querySelectorAll('[data-schedule-modal]').forEach((btn) => {
      btn.addEventListener('click', () => openScheduleModal(btn.dataset.scheduleModal));
    });

    root.querySelectorAll('[data-toggle-extra]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [tn, mode] = btn.dataset.toggleExtra.split(':');
        state.expandedExtras[tn] = state.expandedExtras[tn] === mode ? null : mode;
        renderResultsView(root);
      });
    });

    root.querySelectorAll('[data-compare-chk]').forEach((chk) => {
      chk.addEventListener('change', () => {
        const tn = chk.dataset.compareChk;
        if (chk.checked) {
          if (state.compareList.length >= 3) {
            chk.checked = false;
            return toast('You can compare up to 3 trains side-by-side.', 'info');
          }
          if (!state.compareList.includes(tn)) state.compareList.push(tn);
        } else {
          state.compareList = state.compareList.filter((x) => x !== tn);
        }
        renderCompareDock();
      });
    });

    renderCompareDock();

    root.querySelectorAll('[data-book-now]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const trainNum = btn.dataset.bookNow;
        const train = allTrains.find((t) => t.number === trainNum);
        const clsCode = state.selectedClassPerTrain[trainNum] || train?.classes[0]?.classCode;
        if (!train || !clsCode) return;
        const calKey = `${trainNum}:${clsCode}`;
        const chosenDate = state.expandedCalendar[calKey]?.selectedDate || data.query.date;
        const clsObj = train.classes.find((c) => c.classCode === clsCode);
        if (!clsObj) return;
        startBookingFlow(train, clsObj, chosenDate, data.query.quota);
      });
    });
  }

  function renderTrainCard(t, data) {
    const selectedCls = state.selectedClassPerTrain[t.number] || t.classes[0]?.classCode;
    const selectedClsObj = t.classes.find((c) => c.classCode === selectedCls) || t.classes[0];
    const calKey = `${t.number}:${selectedCls}`;
    const calState = state.expandedCalendar[calKey];
    const badgeClass = t.type.toLowerCase().replace(/\s+/g, '');
    const gr = window.GLOBAL_RAIL;
    const carbon = gr.calcCarbon(t.distanceKm);
    const crowd = gr.getCrowding(t.number, selectedClsObj);
    const split = gr.calcSplitSave(t, selectedClsObj);
    const onTimePct = Math.round(86 + gr.detHash(`ot:${t.number}`) * 12);
    const extraMode = state.expandedExtras[t.number];
    const fromLinks = gr.getStationLinks(t.from.code);
    const toLinks = gr.getStationLinks(t.to.code);
    const inCompare = state.compareList.includes(t.number);

    return `
      <article class="train-card">
        <div class="train-card-header">
          <div class="train-title">
            <span>${esc(t.name)} (${esc(t.number)})</span>
            <span class="type-badge ${esc(badgeClass)}">${esc(t.type)}</span>
            ${t.pantry ? `<span class="ac-code" title="Pantry Car Available">${window.RC_ICONS.utensils} Pantry</span>` : ''}
            ${!t.runsOnDate ? '<span class="avail-badge na">Runs other days</span>' : ''}
          </div>
          <div class="runs-on">
            <span>Runs On:</span>
            ${DAY_LETTERS.map((lbl, idx) => {
              const d = idx + 1;
              const on = t.runDays.includes(d);
              const sel = on && d === data.dayOfWeek;
              return `<span class="day-dot ${on ? 'on' : ''} ${sel ? 'selected' : ''}">${lbl}</span>`;
            }).join('')}
            <button type="button" class="btn btn-ghost btn-sm" style="margin-left:8px" data-schedule-modal="${esc(t.number)}">Schedule</button>
          </div>
        </div>

        <div class="train-card-body">
          <div class="train-meta-pills">
            <span class="meta-pill eco" title="Switzerland SBB style CO2 savings vs flying">${window.RC_ICONS.leaf} ${carbon.savedVsFlight} kg CO₂ saved (${carbon.pctVsFlight}% less)</span>
            <span class="meta-pill crowd-${crowd.cls}" title="UK Trainline style crowding estimate">${window.RC_ICONS.users} ${esc(crowd.label)} (${crowd.pct}%)</span>
            <span class="meta-pill" title="DB style historical punctuality">${window.RC_ICONS.clock} ${onTimePct}% On-Time</span>
            ${split ? `<span class="meta-pill split" title="UK Trainline SplitSave estimate">${window.RC_ICONS.scissors} SplitSave: ~${formatINR(split.saving)} via ${esc(split.splitAt)}</span>` : ''}
          </div>

          <div class="train-timing">
            <div class="timing-end">
              <strong>${esc(t.from.departureTime)}</strong>
              <span class="timing-stn">${esc(t.from.code)} • ${esc(fmtShortDate(t.from.date))} • PF ${esc(t.from.platform)}</span>
            </div>
            <div class="timing-mid">
              <div class="timing-dur">${esc(t.durationText)} hrs</div>
              <div class="timing-line"></div>
              <div class="timing-dist">${t.distanceKm} km${t.dayDiff > 0 ? ` • +${t.dayDiff} Day` : ' • Same Day'} • Avg ${t.avgSpeedKmph} km/h</div>
            </div>
            <div class="timing-end right">
              <strong>${esc(t.to.arrivalTime)}</strong>
              <span class="timing-stn">${esc(t.to.code)} • ${esc(fmtShortDate(t.to.date))} • PF ${esc(t.to.platform)}</span>
            </div>
          </div>

          <div class="class-strip">
            ${t.classes.map((c) => `
              <div class="class-box ${c.classCode === selectedCls ? 'selected' : ''}" data-select-class="${esc(t.number)}:${esc(c.classCode)}">
                <div class="class-box-top">
                  <span>${esc(c.classCode)}</span>
                  <span class="class-fare">${formatINR(c.fare)}</span>
                </div>
                <div>
                  <span class="avail-badge ${esc(c.availability.bucket)}">${esc(c.availability.status)}</span>
                  ${c.availability.bucket === 'waitlist' || c.availability.bucket === 'rac'
                    ? `<span class="prob-chip" title="Simulated Confirmation Probability">${c.availability.probability}% CNF</span>`
                    : ''}
                </div>
              </div>
            `).join('')}
          </div>

          <div class="flex gap-8 wrap mt-8">
            <button type="button" class="btn btn-ghost btn-sm" data-toggle-extra="${esc(t.number)}:coach">
              ${window.RC_ICONS.trainSm} ${extraMode === 'coach' ? 'Hide' : 'Coach Position'} <span class="badge-global de">DB</span>
            </button>
            <button type="button" class="btn btn-ghost btn-sm" data-toggle-extra="${esc(t.number)}:mm">
              ${window.RC_ICONS.metro} ${extraMode === 'mm' ? 'Hide' : 'Last-Mile Transfers'} <span class="badge-global ch">SBB</span>
            </button>
            <label class="check-item" style="margin-left:auto;">
              <input type="checkbox" data-compare-chk="${esc(t.number)}" ${inCompare ? 'checked' : ''} /> Compare
            </label>
          </div>

          ${extraMode === 'coach' ? gr.renderCoachCompositionHTML(t, esc) : ''}
          ${extraMode === 'mm' ? `
            <div class="multimodal-grid">
              <div class="mm-box">
                <h4>Origin: ${esc(t.from.name)} (${esc(t.from.code)})</h4>
                <div class="mm-row">${window.RC_ICONS.metro} <span>${esc(fromLinks.metro)}</span></div>
                <div class="mm-row">${window.RC_ICONS.car} <span>${esc(fromLinks.cab)}</span></div>
                <div class="mm-row">${window.RC_ICONS.bus} <span>${esc(fromLinks.bus)}</span></div>
              </div>
              <div class="mm-box">
                <h4>Destination: ${esc(t.to.name)} (${esc(t.to.code)})</h4>
                <div class="mm-row">${window.RC_ICONS.metro} <span>${esc(toLinks.metro)}</span></div>
                <div class="mm-row">${window.RC_ICONS.car} <span>${esc(toLinks.cab)}</span></div>
                <div class="mm-row">${window.RC_ICONS.bus} <span>${esc(toLinks.bus)}</span></div>
              </div>
            </div>
          ` : ''}

          ${calState ? `
            <div class="avail-calendar">
              ${calState.loading ? '<div class="muted">Loading 6-day availability calendar…</div>' : `
                <div class="cal-grid">
                  ${(calState.data?.calendar || []).map((day) => `
                    <div class="cal-cell ${day.date === calState.selectedDate ? 'active' : ''} ${!day.runs ? 'disabled' : ''}"
                         data-cal-pick="${esc(t.number)}:${esc(selectedCls)}:${esc(day.date)}">
                      <div class="cal-date">${esc(fmtShortDate(day.date))}</div>
                      <div><span class="avail-badge ${esc(day.availability.bucket)}">${esc(day.availability.status)}</span></div>
                      <div class="cal-fare">${day.runs ? formatINR(day.fare) : 'Not running'}</div>
                    </div>
                  `).join('')}
                </div>
              `}
            </div>
          ` : '<div class="muted mt-8" style="font-size:.75rem;">Click any class card above for 6-day live availability calendar.</div>'}
        </div>

        <div class="train-card-footer">
          <div class="muted">
            Selected: <strong>${esc(selectedCls)}</strong> • Date: <strong>${esc(fmtShortDate(calState?.selectedDate || data.query.date))}</strong> •
            ${t.cateringIncluded ? 'Catering included in fare' : 'Optional e-Catering menu'}
          </div>
          <button type="button" class="btn btn-primary" data-book-now="${esc(t.number)}">
            Book Now (${esc(selectedCls)})
          </button>
        </div>
      </article>
    `;
  }

  function renderCompareDock() {
    document.getElementById('compareDock')?.remove();
    if (state.view !== 'results' || !state.compareList.length) return;
    const dock = document.createElement('div');
    dock.id = 'compareDock';
    dock.className = 'compare-dock';
    const trains = (state.results?.trains || []).filter((t) => state.compareList.includes(t.number));
    dock.innerHTML = `
      <span style="font-weight:800;font-size:.82rem;">Compare (${trains.length}/3):</span>
      ${trains.map((t) => `<span class="compare-chip">${esc(t.number)} ${esc(t.name.slice(0, 14))} <button type="button" data-rm-cmp="${esc(t.number)}">×</button></span>`).join('')}
      <button type="button" class="btn btn-primary btn-sm" id="openCompareModalBtn">Compare Side-by-Side</button>
      <button type="button" class="btn btn-ghost btn-sm" id="clearCompareBtn" style="color:#fff;border-color:rgba(255,255,255,.3)">Clear</button>
    `;
    document.body.appendChild(dock);
    dock.querySelectorAll('[data-rm-cmp]').forEach((b) => {
      b.addEventListener('click', () => {
        state.compareList = state.compareList.filter((x) => x !== b.dataset.rmCmp);
        renderView();
      });
    });
    document.getElementById('clearCompareBtn').addEventListener('click', () => {
      state.compareList = [];
      renderView();
    });
    document.getElementById('openCompareModalBtn').addEventListener('click', () => {
      const gr = window.GLOBAL_RAIL;
      const html = `
        <table class="data-table">
          <thead><tr><th>Feature</th>${trains.map((t) => `<th>${esc(t.number)}<br/><span class="muted">${esc(t.name)}</span></th>`).join('')}</tr></thead>
          <tbody>
            <tr><td><strong>Type</strong></td>${trains.map((t) => `<td>${esc(t.type)}</td>`).join('')}</tr>
            <tr><td><strong>Departure → Arrival</strong></td>${trains.map((t) => `<td>${esc(t.from.departureTime)} → ${esc(t.to.arrivalTime)}</td>`).join('')}</tr>
            <tr><td><strong>Duration</strong></td>${trains.map((t) => `<td><strong>${esc(t.durationText)} hrs</strong></td>`).join('')}</tr>
            <tr><td><strong>Avg Speed</strong></td>${trains.map((t) => `<td>${t.avgSpeedKmph} km/h</td>`).join('')}</tr>
            <tr><td><strong>Lowest Fare</strong></td>${trains.map((t) => `<td><strong>${formatINR(Math.min(...t.classes.map((c) => c.fare)))}</strong></td>`).join('')}</tr>
            <tr><td><strong>CO₂ Saved vs Flight</strong></td>${trains.map((t) => `<td style="color:var(--green)">${gr.calcCarbon(t.distanceKm).savedVsFlight} kg</td>`).join('')}</tr>
            <tr><td><strong>Pantry / Catering</strong></td>${trains.map((t) => `<td>${t.cateringIncluded ? 'Included' : (t.pantry ? 'Pantry Car' : 'No')}</td>`).join('')}</tr>
            <tr><td><strong>On-Time Index</strong></td>${trains.map((t) => `<td>${Math.round(86 + gr.detHash(`ot:${t.number}`) * 12)}%</td>`).join('')}</tr>
          </tbody>
        </table>
      `;
      openModal('Side-by-Side Train Comparison', html);
    });
  }

  // ===================================================================
  // 3. MULTI-STEP BOOKING FLOW (Passengers -> Review -> Payment)
  // ===================================================================
  function generateSecurityCode() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let s = '';
    for (let i = 0; i < 6; i++) s += chars[Math.floor(Math.random() * chars.length)];
    return s;
  }

  async function startBookingFlow(train, clsObj, date, quota) {
    if (!state.user) {
      toast('Please sign in to proceed with booking.', 'info');
      openAuthModal('login', () => startBookingFlow(train, clsObj, date, quota));
      return;
    }

    await loadMasterPassengers();
    state.booking = {
      step: 1,
      train,
      classObj: clsObj,
      date,
      quota,
      boarding: train.from.code,
      contactEmail: state.user.email || '',
      contactPhone: state.user.phone || '',
      travelInsurance: true,
      autoUpgrade: true,
      confirmOnly: false,
      autoWaitlistQueue: true,
      seatLetterPref: 'A/F',
      pickedSeats: [],
      selectedMealId: null,
      paymentMethod: 'Demo UPI',
      securityCode: generateSecurityCode(),
      securityInput: '',
      passengers: [
        { name: state.user.full_name || '', age: 29, gender: 'M', berthPref: 'LB', foodPref: 'VEG' },
      ],
      fareBreakdown: null,
    };
    await refreshBookingFareQuote();
    navigate('booking');
  }

  async function refreshBookingFareQuote() {
    const b = state.booking;
    if (!b) return;
    try {
      const res = await api('/api/fare/quote', {
        method: 'POST',
        body: JSON.stringify({
          trainNumber: b.train.number,
          from: b.train.from.code,
          to: b.train.to.code,
          classCode: b.classObj.classCode,
          quota: b.quota,
          passengers: b.passengers.map((p) => ({ age: Number(p.age) || 30, food_pref: p.foodPref })),
          travelInsurance: b.travelInsurance,
        }),
      });
      b.fareBreakdown = res.fareBreakdown;
    } catch (err) {
      console.error('Fare quote failed:', err);
    }
  }

  function renderBookingView(root) {
    const b = state.booking;
    if (!b) return navigate('train-search');
    const fb = b.fareBreakdown || {};

    root.innerHTML = `
      <div class="page-container">
        <div class="stepper">
          <div class="step ${b.step === 1 ? 'active' : (b.step > 1 ? 'done' : '')}">
            <span class="step-num">${b.step > 1 ? '✓' : '1'}</span> Passenger Details
          </div>
          <div class="step-line"></div>
          <div class="step ${b.step === 2 ? 'active' : (b.step > 2 ? 'done' : '')}">
            <span class="step-num">${b.step > 2 ? '✓' : '2'}</span> Review Journey
          </div>
          <div class="step-line"></div>
          <div class="step ${b.step === 3 ? 'active' : ''}">
            <span class="step-num">3</span> Demo Payment
          </div>
        </div>

        <div class="booking-layout">
          <div>
            <!-- Train Summary Header -->
            <div class="card">
              <div class="card-header">
                <h3>${esc(b.train.name)} (${esc(b.train.number)})</h3>
                <span class="avail-badge ${esc(b.classObj.availability.bucket)}">${esc(b.classObj.availability.status)}</span>
              </div>
              <div class="card-body flex justify-between wrap gap-8">
                <div>
                  <strong style="font-size:1.1rem">${esc(b.train.from.departureTime)} | ${esc(b.train.from.code)}</strong>
                  <div class="muted">${esc(b.train.from.name)} • ${esc(fmtLongDate(b.date))}</div>
                </div>
                <div style="text-align:center">
                  <div class="ac-code">${esc(b.classObj.classCode)} • ${esc(b.quota)}</div>
                  <div class="muted mt-8">${esc(b.train.durationText)} hrs • ${b.train.distanceKm} km</div>
                </div>
                <div style="text-align:right">
                  <strong style="font-size:1.1rem">${esc(b.train.to.arrivalTime)} | ${esc(b.train.to.code)}</strong>
                  <div class="muted">${esc(b.train.to.name)}</div>
                </div>
              </div>
            </div>

            ${b.step === 1 ? renderBookingStep1(b) : (b.step === 2 ? renderBookingStep2(b) : renderBookingStep3(b))}
          </div>

          <!-- Sticky Fare Summary -->
          <aside class="fare-sticky">
            <div class="card">
              <div class="card-header"><h3>Fare Summary</h3></div>
              <div class="card-body">
                <div class="fare-row"><span>Base Fare (${fb.passengerCount || b.passengers.length} pax)</span><span>${formatINR(fb.baseFare || 0)}</span></div>
                ${fb.concessionDiscount > 0 ? `<div class="fare-row" style="color:var(--green)"><span>Concession Discount</span><span>−${formatINR(fb.concessionDiscount)}</span></div>` : ''}
                <div class="fare-row"><span>Reservation Charge</span><span>${formatINR(fb.reservationCharge || 0)}</span></div>
                ${fb.superfastCharge > 0 ? `<div class="fare-row"><span>Superfast Charge</span><span>${formatINR(fb.superfastCharge)}</span></div>` : ''}
                ${fb.tatkalCharge > 0 ? `<div class="fare-row"><span>Tatkal Charge</span><span>${formatINR(fb.tatkalCharge)}</span></div>` : ''}
                ${fb.cateringCharge > 0 ? `<div class="fare-row"><span>Catering Charge</span><span>${formatINR(fb.cateringCharge)}</span></div>` : ''}
                ${fb.gst > 0 ? `<div class="fare-row"><span>GST (5%)</span><span>${formatINR(fb.gst)}</span></div>` : ''}
                <div class="fare-row"><span>Travel Insurance</span><span>${formatINR(fb.travelInsurance || 0)}</span></div>
                <div class="fare-row"><span>Convenience Fee (incl. GST)</span><span>${formatINR(fb.convenienceFee || 0)}</span></div>
                <div class="fare-row total"><span>Total Payable</span><span>${formatINR(fb.grandTotal || 0)}</span></div>
                <p class="muted mt-8" style="font-size:.75rem;">Simulated fare computed on local backend. No real payment is charged.</p>
              </div>
            </div>
          </aside>
        </div>
      </div>
    `;

    wireBookingEvents(root);
  }

  function renderBookingStep1(b) {
    return `
      <div class="card">
        <div class="card-header">
          <h3>Passenger Details (Up to 6)</h3>
          <button type="button" class="btn btn-outline btn-sm" id="addPaxBtn" ${b.passengers.length >= 6 ? 'disabled' : ''}>+ Add Passenger</button>
        </div>
        <div class="card-body">
          ${state.masterPassengers.length ? `
            <div class="mb-12">
              <div class="muted" style="font-weight:700;">Quick Add from Master List:</div>
              <div class="chip-row">
                ${state.masterPassengers.map((mp) => `
                  <button type="button" class="chip" data-add-mp="${mp.id}">+ ${esc(mp.name)} (${mp.age}${mp.gender})</button>
                `).join('')}
              </div>
            </div>
          ` : ''}

          <div id="paxList">
            ${b.passengers.map((p, idx) => `
              <div class="pax-row" data-pax-idx="${idx}">
                <div class="field">
                  <label>Passenger ${idx + 1} Name</label>
                  <input class="input" data-pax-field="name" value="${esc(p.name)}" placeholder="Full Name" />
                </div>
                <div class="field">
                  <label>Age</label>
                  <input class="input" type="number" min="1" max="120" data-pax-field="age" value="${esc(p.age)}" />
                </div>
                <div class="field">
                  <label>Gender</label>
                  <select class="select" data-pax-field="gender">
                    <option value="M" ${p.gender === 'M' ? 'selected' : ''}>Male</option>
                    <option value="F" ${p.gender === 'F' ? 'selected' : ''}>Female</option>
                    <option value="T" ${p.gender === 'T' ? 'selected' : ''}>Transgender</option>
                  </select>
                </div>
                <div class="field">
                  <label>Berth Pref</label>
                  <select class="select" data-pax-field="berthPref">
                    ${BERTH_PREFS.map((bp) => `<option value="${bp.code}" ${p.berthPref === bp.code ? 'selected' : ''}>${esc(bp.label)}</option>`).join('')}
                  </select>
                </div>
                <div class="field">
                  <label>Meal Choice</label>
                  <select class="select" data-pax-field="foodPref">
                    <option value="VEG" ${p.foodPref === 'VEG' ? 'selected' : ''}>Veg</option>
                    <option value="NON_VEG" ${p.foodPref === 'NON_VEG' ? 'selected' : ''}>Non-Veg</option>
                    <option value="NO_FOOD" ${p.foodPref === 'NO_FOOD' ? 'selected' : ''}>No Food</option>
                  </select>
                </div>
                <button type="button" class="btn btn-danger btn-sm" data-rm-pax="${idx}" ${b.passengers.length <= 1 ? 'disabled' : ''}>✕</button>
              </div>
            `).join('')}
          </div>

          <div class="search-form-grid mt-12">
            <div class="field">
              <label>Boarding Station</label>
              <select class="select" id="bkBoarding">
                ${(b.train.boardingOptions || []).map((opt) => `
                  <option value="${esc(opt.code)}" ${b.boarding === opt.code ? 'selected' : ''}>
                    ${esc(opt.name)} (${esc(opt.code)}) — ${esc(opt.departureTime)}
                  </option>
                `).join('')}
              </select>
            </div>
            <div class="field">
              <label>Contact Mobile (10 digits)</label>
              <input class="input" id="bkPhone" value="${esc(b.contactPhone)}" maxlength="10" placeholder="9876543210" />
            </div>
            <div class="field full">
              <label>Contact Email (Ticket Copy)</label>
              <input class="input" type="email" id="bkEmail" value="${esc(b.contactEmail)}" placeholder="you@example.com" />
            </div>
          </div>

          <div class="checkbox-grid mt-12">
            <label class="check-item"><input type="checkbox" id="bkUpgrade" ${b.autoUpgrade ? 'checked' : ''} /> Consider for Auto Upgradation</label>
            <label class="check-item"><input type="checkbox" id="bkConfirmOnly" ${b.confirmOnly ? 'checked' : ''} /> Book only if confirm berths allotted</label>
            <label class="check-item"><input type="checkbox" id="bkInsurance" ${b.travelInsurance ? 'checked' : ''} /> Travel Insurance (₹0.45 / person)</label>
            <label class="check-item"><input type="checkbox" id="bkHoubu" ${b.autoWaitlistQueue ? 'checked' : ''} /> Auto-Waitlist Backup Queue <span class="badge-global cn">12306</span></label>
          </div>

          <div class="seat-map-wrap">
            <div class="flex justify-between items-center wrap gap-8 mb-8">
              <div>
                <strong>Interactive Coach Seat Map</strong>
                <span class="badge-global jp">SmartEX</span>
                <span class="badge-global uk">LNER</span>
              </div>
              <select id="seatCoachSelect" class="select" style="width:auto;padding:4px 8px;font-size:.8rem;">
                ${Array.from({ length: Math.min(b.classObj.coaches || 4, 6) }, (_, i) => `
                  <option value="${i + 1}" ${state.seatPickerCoach === i + 1 ? 'selected' : ''}>Coach ${esc(b.classObj.coachPrefix || 'B')}${i + 1}${i === 0 ? ' (Quiet Zone)' : ''}</option>
                `).join('')}
              </select>
            </div>
            <div class="pref-letter-row mb-8">
              <span class="muted" style="align-self:center;font-size:.74rem;font-weight:700;">12306 Seat Pref:</span>
              ${[['A/F', 'Window (A/F)'], ['C/D', 'Aisle (C/D)'], ['B', 'Middle (B)'], ['ANY', 'Any']].map(([k, lbl]) => `
                <button type="button" class="letter-btn ${b.seatLetterPref === k ? 'active' : ''}" data-letter-pref="${k}">${lbl}</button>
              `).join('')}
            </div>
            ${(() => {
              const map = window.GLOBAL_RAIL.generateCoachSeatMap(b.classObj.coachPrefix || 'B', state.seatPickerCoach, b.classObj.classCode, `${b.train.number}:${b.date}`);
              return `
                <div class="seat-legend">
                  <span><i class="legend-dot" style="background:#fff;border:1.5px solid #94a3b8"></i>Available</span>
                  <span><i class="legend-dot" style="background:#fb792b"></i>Selected (${b.pickedSeats.length}/${b.passengers.length})</span>
                  <span><i class="legend-dot" style="background:#e2e8f0"></i>Booked</span>
                  <span><i class="legend-dot" style="background:#fff;box-shadow:inset 0 -3px 0 #0ea5e9;border:1px solid #94a3b8"></i>Quiet Zone</span>
                </div>
                <div class="seat-grid" style="grid-template-columns:repeat(${map.cols}, minmax(58px, 1fr))">
                  ${map.seats.map((s) => {
                    const id = `${map.coach}-${s.no}`;
                    const sel = b.pickedSeats.includes(id);
                    return `
                      <button type="button" class="seat-btn ${s.occupied ? 'occupied' : ''} ${sel ? 'selected' : ''} ${s.attrs.includes('Quiet') ? 'quiet' : ''}"
                              data-seat-id="${esc(id)}" ${s.occupied ? 'disabled' : ''}
                              title="${esc(id)} (${s.label}, ${s.facing}${s.attrs.length ? ' • ' + s.attrs.join(', ') : ''})">
                        <div>${s.no} <span style="opacity:.75">${s.label}</span></div>
                        <div style="font-size:.6rem;font-weight:600;opacity:.8">${s.attrs.includes('Power') ? window.RC_ICONS.bolt : ''}${s.attrs.includes('Table') ? ' T' : ''}${s.facing === 'FWD' ? ' ↑' : ' ↓'}</div>
                      </button>
                    `;
                  }).join('')}
                </div>
                ${b.pickedSeats.length ? `<div class="muted mt-8" style="font-size:.76rem;">Preferred Seats Requested: <strong>${esc(b.pickedSeats.join(', '))}</strong> (simulated preference).</div>` : ''}
              `;
            })()}
          </div>

          <div class="mt-12">
            <strong style="color:var(--navy);font-size:.88rem;">Optional e-Catering Pre-Order <span class="badge-global in">Onboard</span> <span class="badge-global jp">Ekiben</span></strong>
            <div class="catering-grid">
              ${window.GLOBAL_RAIL.CATERING_MENU.map((m) => `
                <div class="meal-card ${b.selectedMealId === m.id ? 'selected' : ''}" data-meal-pick="${esc(m.id)}">
                  <div class="flex justify-between">
                    <strong style="font-size:.82rem;">${esc(m.name)}</strong>
                    <span style="color:var(--saffron-dark);font-weight:800;font-size:.8rem;">${formatINR(m.price)}</span>
                  </div>
                  <div class="muted" style="font-size:.72rem;margin-top:3px;">${esc(m.desc)}</div>
                </div>
              `).join('')}
            </div>
          </div>

          <div class="flex justify-between mt-16">
            <button type="button" class="btn btn-ghost" id="bkBackResults">← Back to Trains</button>
            <button type="button" class="btn btn-primary btn-lg" id="bkToStep2">Continue to Review →</button>
          </div>
        </div>
      </div>
    `;
  }

  function renderBookingStep2(b) {
    return `
      <div class="card">
        <div class="card-header"><h3>Review Journey &amp; Passengers</h3></div>
        <div class="card-body">
          <p class="muted mb-8">
            Boarding at <strong>${esc(b.boarding)}</strong> • Contact: <strong>${esc(b.contactPhone)}</strong> • Email: <strong>${esc(b.contactEmail)}</strong>
          </p>
          <table class="data-table">
            <thead>
              <tr><th>#</th><th>Passenger Name</th><th>Age</th><th>Gender</th><th>Berth Pref</th><th>Meal</th></tr>
            </thead>
            <tbody>
              ${b.passengers.map((p, i) => `
                <tr>
                  <td>${i + 1}</td>
                  <td><strong>${esc(p.name)}</strong></td>
                  <td>${esc(p.age)}</td>
                  <td>${esc(p.gender)}</td>
                  <td>${esc(p.berthPref)}</td>
                  <td>${esc(p.foodPref)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>

          <div class="mt-16">
            <label style="font-size:.78rem;font-weight:700;color:var(--navy);text-transform:uppercase;">Simulated Security Check (Demo Verification Only)</label>
            <div class="security-box mt-8">
              <span class="security-code" id="secCodeText">${esc(b.securityCode)}</span>
              <button type="button" class="btn btn-ghost btn-sm" id="secRefreshBtn">${window.RC_ICONS.refresh} Refresh</button>
              <input class="input" id="secInput" style="max-width:180px" placeholder="Enter code above" value="${esc(b.securityInput)}" />
            </div>
          </div>

          <div class="flex justify-between mt-16">
            <button type="button" class="btn btn-ghost" id="bkBackStep1">← Edit Passengers</button>
            <button type="button" class="btn btn-primary btn-lg" id="bkToStep3">Proceed to Payment →</button>
          </div>
        </div>
      </div>
    `;
  }

  function renderBookingStep3(b) {
    const methods = [
      { id: 'Demo UPI', desc: 'Instant simulated UPI approval (no real app needed)' },
      { id: 'Demo RailWallet', desc: `Simulated Wallet Balance: ${formatINR(state.user?.wallet_balance || 0)}` },
      { id: 'Demo Credit/Debit Card', desc: 'Simulated card checkout (never enter real card numbers)' },
      { id: 'Demo Net Banking', desc: 'Simulated bank transfer approval' },
    ];
    return `
      <div class="card">
        <div class="card-header"><h3>Simulated Payment Gateway</h3></div>
        <div class="card-body">
          <div class="alert-strip mb-12" style="margin-top:0">
            <span><strong>SIMULATED CHECKOUT:</strong> Zero real money is charged. Do not enter real bank or card credentials.</span>
          </div>
          <div class="pay-methods">
            ${methods.map((m) => `
              <label class="pay-option ${b.paymentMethod === m.id ? 'selected' : ''}">
                <input type="radio" name="payMethod" value="${esc(m.id)}" ${b.paymentMethod === m.id ? 'checked' : ''} />
                <div>
                  <strong>${esc(m.id)}</strong>
                  <div class="muted">${esc(m.desc)}</div>
                </div>
              </label>
            `).join('')}
          </div>

          <div class="flex justify-between mt-16">
            <button type="button" class="btn btn-ghost" id="bkBackStep2">← Back</button>
            <button type="button" class="btn btn-primary btn-lg" id="bkConfirmPay">
              Pay ${formatINR(b.fareBreakdown?.grandTotal || 0)} &amp; Book (Demo)
            </button>
          </div>
        </div>
      </div>
    `;
  }

  function wireBookingEvents(root) {
    const b = state.booking;
    if (!b) return;

    if (b.step === 1) {
      root.querySelectorAll('.pax-row').forEach((row) => {
        const idx = Number(row.dataset.paxIdx);
        row.querySelectorAll('[data-pax-field]').forEach((input) => {
          input.addEventListener('change', async () => {
            const field = input.dataset.paxField;
            b.passengers[idx][field] = field === 'age' ? Number(input.value) : input.value;
            if (field === 'age' || field === 'foodPref') {
              await refreshBookingFareQuote();
              renderBookingView(root);
            }
          });
        });
      });

      root.querySelectorAll('[data-rm-pax]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          b.passengers.splice(Number(btn.dataset.rmPax), 1);
          await refreshBookingFareQuote();
          renderBookingView(root);
        });
      });

      document.getElementById('addPaxBtn')?.addEventListener('click', async () => {
        if (b.passengers.length >= 6) return;
        b.passengers.push({ name: '', age: 25, gender: 'M', berthPref: 'NP', foodPref: 'VEG' });
        await refreshBookingFareQuote();
        renderBookingView(root);
      });

      root.querySelectorAll('[data-add-mp]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          if (b.passengers.length >= 6) return toast('Maximum 6 passengers allowed per ticket.', 'error');
          const mp = state.masterPassengers.find((x) => String(x.id) === btn.dataset.addMp);
          if (!mp) return;
          const emptyIdx = b.passengers.findIndex((p) => !p.name.trim());
          const item = { name: mp.name, age: mp.age, gender: mp.gender, berthPref: mp.berth_pref, foodPref: mp.food_pref };
          if (emptyIdx >= 0) b.passengers[emptyIdx] = item;
          else b.passengers.push(item);
          await refreshBookingFareQuote();
          renderBookingView(root);
        });
      });

      document.getElementById('bkBoarding')?.addEventListener('change', (e) => { b.boarding = e.target.value; });
      document.getElementById('bkPhone')?.addEventListener('input', (e) => { b.contactPhone = e.target.value; });
      document.getElementById('bkEmail')?.addEventListener('input', (e) => { b.contactEmail = e.target.value; });
      document.getElementById('bkUpgrade')?.addEventListener('change', (e) => { b.autoUpgrade = e.target.checked; });
      document.getElementById('bkConfirmOnly')?.addEventListener('change', (e) => { b.confirmOnly = e.target.checked; });
      document.getElementById('bkInsurance')?.addEventListener('change', async (e) => {
        b.travelInsurance = e.target.checked;
        await refreshBookingFareQuote();
        renderBookingView(root);
      });
      document.getElementById('bkHoubu')?.addEventListener('change', (e) => { b.autoWaitlistQueue = e.target.checked; });
      document.getElementById('seatCoachSelect')?.addEventListener('change', (e) => {
        state.seatPickerCoach = Number(e.target.value);
        renderBookingView(root);
      });
      root.querySelectorAll('[data-letter-pref]').forEach((btn) => {
        btn.addEventListener('click', () => {
          b.seatLetterPref = btn.dataset.letterPref;
          renderBookingView(root);
        });
      });
      root.querySelectorAll('[data-seat-id]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.dataset.seatId;
          if (b.pickedSeats.includes(id)) {
            b.pickedSeats = b.pickedSeats.filter((x) => x !== id);
          } else {
            if (b.pickedSeats.length >= b.passengers.length) b.pickedSeats.shift();
            b.pickedSeats.push(id);
          }
          renderBookingView(root);
        });
      });
      root.querySelectorAll('[data-meal-pick]').forEach((card) => {
        card.addEventListener('click', () => {
          const id = card.dataset.mealPick;
          b.selectedMealId = b.selectedMealId === id ? null : id;
          toast(b.selectedMealId ? 'Meal added as onboard e-Catering preference (demo).' : 'Meal preference removed.', 'info');
          renderBookingView(root);
        });
      });

      document.getElementById('bkBackResults')?.addEventListener('click', () => navigate('results'));
      document.getElementById('bkToStep2')?.addEventListener('click', async () => {
        for (const p of b.passengers) {
          if (!p.name || p.name.trim().length < 2) return toast('Enter full name for every passenger.', 'error');
          if (!p.age || p.age < 1 || p.age > 120) return toast('Enter a valid age (1–120) for every passenger.', 'error');
        }
        if (!/^\d{10}$/.test(b.contactPhone.trim())) return toast('Enter a valid 10-digit mobile number.', 'error');
        await refreshBookingFareQuote();
        b.step = 2;
        renderBookingView(root);
      });
    } else if (b.step === 2) {
      document.getElementById('secRefreshBtn')?.addEventListener('click', () => {
        b.securityCode = generateSecurityCode();
        b.securityInput = '';
        renderBookingView(root);
      });
      document.getElementById('secInput')?.addEventListener('input', (e) => { b.securityInput = e.target.value; });
      document.getElementById('bkBackStep1')?.addEventListener('click', () => { b.step = 1; renderBookingView(root); });
      document.getElementById('bkToStep3')?.addEventListener('click', () => {
        if (b.securityInput.trim().toUpperCase() !== b.securityCode) {
          return toast('Security code does not match. Please try again.', 'error');
        }
        b.step = 3;
        renderBookingView(root);
      });
    } else if (b.step === 3) {
      root.querySelectorAll('input[name="payMethod"]').forEach((r) => {
        r.addEventListener('change', () => {
          b.paymentMethod = r.value;
          renderBookingView(root);
        });
      });
      document.getElementById('bkBackStep2')?.addEventListener('click', () => { b.step = 2; renderBookingView(root); });
      document.getElementById('bkConfirmPay')?.addEventListener('click', async (e) => {
        const btn = e.currentTarget;
        btn.disabled = true;
        btn.textContent = 'Processing Demo Payment…';
        try {
          const res = await api('/api/bookings', {
            method: 'POST',
            body: JSON.stringify({
              trainNumber: b.train.number,
              from: b.train.from.code,
              to: b.train.to.code,
              boarding: b.boarding,
              date: b.date,
              classCode: b.classObj.classCode,
              quota: b.quota,
              passengers: b.passengers,
              contactEmail: b.contactEmail,
              contactPhone: b.contactPhone,
              paymentMethod: b.paymentMethod,
              travelInsurance: b.travelInsurance,
              autoUpgrade: b.autoUpgrade,
              confirmOnly: b.confirmOnly,
            }),
          });
          state.user = res.user;
          state.lastTicket = res.booking;
          state.booking = null;
          renderHeaderAuth();
          toast(`Ticket booked! PNR: ${res.booking.pnr}`, 'success');
          navigate('ticket');
        } catch (err) {
          toast(err.message, 'error');
          btn.disabled = false;
          btn.textContent = `Pay ${formatINR(b.fareBreakdown?.grandTotal || 0)} & Book (Demo)`;
        }
      });
    }
  }

  // ===================================================================
  // 4. ERS e-TICKET VIEW
  // ===================================================================
  function renderTicketView(root) {
    const t = state.lastTicket;
    if (!t) return navigate('my-bookings');

    root.innerHTML = `
      <div class="page-container">
        <div class="flex justify-between items-center mb-12 no-print wrap gap-8">
          <h2 style="margin:0;color:var(--navy)">Electronic Reservation Slip (ERS) — Demo</h2>
          <div class="flex gap-8 wrap">
            ${t.status === 'CNF' ? `
              <button type="button" class="btn ${state.checkedInPnrs.has(t.pnr) ? 'btn-navy' : 'btn-outline'}" id="komfortCheckInBtn">
                ${state.checkedInPnrs.has(t.pnr) ? '✓ Komfort Checked-In' : 'Komfort Check-In'} <span class="badge-global de">DB</span>
              </button>
            ` : ''}
            <button type="button" class="btn btn-outline" id="printTicketBtn">${window.RC_ICONS.print} Print Ticket</button>
            <button type="button" class="btn btn-navy" data-nav="my-bookings">My Bookings</button>
            <button type="button" class="btn btn-primary" data-nav="train-search">Book Another</button>
          </div>
        </div>

        <div class="ers-ticket">
          <div class="ers-header">
            <div>
              <div style="font-size:1.25rem;font-weight:800;">Tarianis Demo Railway e-Ticket (SIMULATOR)</div>
              <div style="font-size:.82rem;opacity:.88;">Transaction ID: ${esc(t.transaction_id)} • Booked: ${esc(new Date(t.created_at).toLocaleString('en-IN'))}</div>
            </div>
            <div style="text-align:right">
              <div style="font-size:.75rem;opacity:.85;">PNR NUMBER</div>
              <div style="font-size:1.45rem;font-weight:800;letter-spacing:.06em">${esc(t.pnr)}</div>
            </div>
          </div>

          <div class="ers-meta-grid">
            <div>
              <small>Train No. / Name</small>
              <strong>${esc(t.train?.number)} / ${esc(t.train?.name)}</strong>
            </div>
            <div>
              <small>Class &amp; Quota</small>
              <strong>${esc(t.class_code)} • ${esc(t.quotaMeta?.label || t.quota)}</strong>
            </div>
            <div>
              <small>Status</small>
              <strong style="color:${t.status === 'CNF' ? 'var(--green)' : (t.status === 'CANCELLED' ? 'var(--red)' : 'var(--amber)')}">${esc(t.status)}</strong>
            </div>
            <div>
              <small>Total Fare</small>
              <strong>${formatINR(t.total_fare)}</strong>
            </div>
            <div>
              <small>From</small>
              <strong>${esc(t.fromStation?.name)} (${esc(t.from_code)})</strong>
              <div class="muted">${esc(fmtShortDate(t.journey_date))} • ${esc(t.departureTime)}</div>
            </div>
            <div>
              <small>Boarding At</small>
              <strong>${esc(t.boardingStation?.name)} (${esc(t.boarding_code)})</strong>
              <div class="muted">Dep: ${esc(t.boardingTime)}</div>
            </div>
            <div>
              <small>To</small>
              <strong>${esc(t.toStation?.name)} (${esc(t.to_code)})</strong>
              <div class="muted">${esc(fmtShortDate(t.arrival_date))} • ${esc(t.arrivalTime)}</div>
            </div>
            <div>
              <small>Distance &amp; Duration</small>
              <strong>${t.distanceKm} km • ${esc(t.durationText)} hrs</strong>
            </div>
          </div>

          <div class="card-body">
            <div class="flex justify-between wrap gap-8 items-center">
              <div style="flex:1;min-width:280px;">
                <h3 style="margin:0 0 8px;color:var(--navy)">Passenger Details</h3>
                <table class="data-table">
                  <thead>
                    <tr><th>#</th><th>Name</th><th>Age/Sex</th><th>Booking Status</th><th>Current Status</th><th>Fare</th></tr>
                  </thead>
                  <tbody>
                    ${t.passengers.map((p) => `
                      <tr>
                        <td>${p.seq}</td>
                        <td><strong>${esc(p.name)}</strong></td>
                        <td>${p.age} / ${esc(p.gender)}</td>
                        <td>${esc(p.booking_status)}</td>
                        <td><span class="avail-badge ${p.current_status.startsWith('CNF') ? 'available' : (p.current_status === 'CAN' ? 'waitlist' : 'rac')}">${esc(p.current_status)}</span></td>
                        <td>${formatINR(p.fare)}</td>
                      </tr>
                    `).join('')}
                  </tbody>
                </table>
              </div>
              <div style="text-align:center;padding:8px 16px;">
                ${window.RC_ICONS.qr(t.pnr)}
                <div class="muted mt-8" style="font-size:.7rem;">DEMO VERIFICATION QR</div>
              </div>
            </div>
            <p class="muted mt-12" style="font-size:.76rem;border-top:1px dashed var(--border);padding-top:10px;">
              Payment Method: <strong>${esc(t.payment_method)}</strong> • Contact: ${esc(t.contact_phone)} / ${esc(t.contact_email)} •
              <em>This is a locally simulated ticket generated for educational testing. Not valid for real rail travel.</em>
            </p>
          </div>
        </div>
      </div>
    `;

    document.getElementById('printTicketBtn')?.addEventListener('click', () => window.print());
    document.getElementById('komfortCheckInBtn')?.addEventListener('click', () => {
      if (state.checkedInPnrs.has(t.pnr)) {
        state.checkedInPnrs.delete(t.pnr);
        toast('Komfort Check-In cleared.', 'info');
      } else {
        state.checkedInPnrs.add(t.pnr);
        toast('DB-style Komfort Check-In active! Conductor sees you seated (simulated).', 'success');
      }
      renderTicketView(root);
    });
  }

  // ===================================================================
  // 10. LIVE TRAIN RUNNING STATUS (DB Navigator Style)
  // ===================================================================
  async function loadLiveStatus(trainNumber) {
    try {
      const sched = await api(`/api/trains/${trainNumber}/schedule`);
      state.liveStatusResult = window.GLOBAL_RAIL.buildLiveStatus(sched.train, sched.stops);
      renderLiveStatusView(document.getElementById('appRoot'));
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  function renderLiveStatusView(root) {
    const ls = state.liveStatusResult;
    root.innerHTML = `
      <div class="page-container">
        <div class="card">
          <div class="card-header">
            <h2>Live Train Running Status <span class="badge-global de">DB Navigator Style</span></h2>
            <span class="muted">Simulated GPS telemetry &amp; delay estimator</span>
          </div>
          <div class="card-body">
            <form id="liveForm" class="flex gap-8 wrap items-center">
              <select id="liveSelect" class="select" style="max-width:440px">
                ${state.trainsCatalog.map((t) => `<option value="${esc(t.number)}" ${ls?.train?.number === t.number ? 'selected' : ''}>${esc(t.number)} — ${esc(t.name)} (${esc(t.origin)} → ${esc(t.destination)})</option>`).join('')}
              </select>
              <button type="submit" class="btn btn-primary">Track Train Live</button>
            </form>
          </div>
        </div>

        ${ls ? `
          <div class="card">
            <div class="card-header">
              <h3>${esc(ls.train.number)} — ${esc(ls.train.name)} (${esc(ls.train.type)})</h3>
              <span class="avail-badge ${ls.delayMin <= 10 ? 'available' : 'rac'}">${esc(ls.statusText)}</span>
            </div>
            <div class="card-body">
              <div class="kpi-strip" style="margin-top:0">
                <div class="kpi-card"><div class="kpi-val">${ls.speedKmph} <span style="font-size:.9rem">km/h</span></div><div class="kpi-lbl">Simulated Speed</div></div>
                <div class="kpi-card accent"><div class="kpi-val">+${ls.delayMin}m</div><div class="kpi-lbl">Current Delay</div></div>
                <div class="kpi-card green"><div class="kpi-val">${esc(ls.nextStation?.station_code || '—')}</div><div class="kpi-lbl">Next Halt (PF ${esc(ls.nextStation?.platform || '1')})</div></div>
                <div class="kpi-card"><div class="kpi-val">${esc(ls.updatedAt)}</div><div class="kpi-lbl">Last Telemetry Ping</div></div>
              </div>

              <div class="live-track-bar" style="margin-top:28px">
                <div class="live-track-fill" style="width:${ls.progressPct}%"></div>
                <span class="live-train-pin" style="left:${ls.progressPct}%">${window.RC_ICONS.trainSm} ${esc(ls.train.number)} • ${ls.progressPct}%</span>
              </div>
              <div class="flex justify-between muted">
                <span><strong>${esc(ls.stops[0]?.station_code)}</strong> (${esc(ls.stops[0]?.departure_time)})</span>
                <span>Last passed: <strong>${esc(ls.lastStation?.station_name)}</strong> → Approaching <strong>${esc(ls.nextStation?.station_name)}</strong></span>
                <span><strong>${esc(ls.stops[ls.stops.length - 1]?.station_code)}</strong> (${esc(ls.stops[ls.stops.length - 1]?.arrival_time)})</span>
              </div>

              <table class="data-table mt-16">
                <thead><tr><th>Station</th><th>Sch. Arr</th><th>Sch. Dep</th><th>PF</th><th>Dist</th><th>Live Status</th></tr></thead>
                <tbody>
                  ${ls.stops.map((st, idx) => `
                    <tr style="${idx === ls.currentIdx ? 'background:var(--navy-soft)' : ''}">
                      <td><strong>${esc(st.station_code)}</strong> — ${esc(st.station_name)}</td>
                      <td>${esc(st.arrival_time)}</td>
                      <td>${esc(st.departure_time)}</td>
                      <td>PF ${esc(st.platform)}</td>
                      <td>${st.distance_km} km</td>
                      <td>${idx < ls.currentIdx ? '<span class="avail-badge available">DEPARTED</span>' : (idx === ls.currentIdx ? '<span class="avail-badge rac">CURRENT</span>' : `<span class="muted">ETA +${ls.delayMin}m</span>`)}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          </div>
        ` : '<div class="card"><div class="card-body empty-state">Pick a train above and click <strong>Track Train Live</strong> to view simulated telemetry.</div></div>'}
      </div>
    `;

    document.getElementById('liveForm').addEventListener('submit', (e) => {
      e.preventDefault();
      loadLiveStatus(document.getElementById('liveSelect').value);
    });
  }

  // ===================================================================
  // 11. ELECTRONIC STATION DEPARTURE BOARD (LED Split-Flap Style)
  // ===================================================================
  function renderStationBoardView(root) {
    const code = state.boardStation || 'NDLS';
    const gr = window.GLOBAL_RAIL;
    const rows = state.trainsCatalog
      .filter((t) => t.origin === code || t.destination === code || gr.detHash(`sb:${code}:${t.number}`) > 0.72)
      .slice(0, 12)
      .map((t) => {
        const h = gr.detHash(`row:${code}:${t.number}`);
        const delay = Math.round(h * 18);
        const hr = String(Math.floor(h * 24)).padStart(2, '0');
        const mn = String(Math.floor((h * 60) % 60)).padStart(2, '0');
        const pf = 1 + Math.floor(h * 12);
        return {
          number: t.number,
          name: t.name,
          dir: t.origin === code ? `TO ${t.destination}` : (t.destination === code ? `FROM ${t.origin}` : `${t.origin} → ${t.destination}`),
          time: `${hr}:${mn}`,
          pf,
          delay,
          status: delay <= 3 ? 'ON TIME' : `DELAY +${delay}M`,
        };
      })
      .sort((a, b) => a.time.localeCompare(b.time));

    const links = gr.getStationLinks(code);
    root.innerHTML = `
      <div class="page-container">
        <div class="card mb-12">
          <div class="card-body flex justify-between items-center wrap gap-8">
            <div>
              <h2 style="margin:0;color:var(--navy)">Electronic Station Departure Board <span class="badge-global cn">LED Display</span></h2>
              <div class="muted">Simulated live station departures, platforms &amp; SBB-style station transfer guide.</div>
            </div>
            <select id="boardStnSelect" class="select" style="width:auto;min-width:240px;">
              ${state.stations.map((s) => `<option value="${esc(s.code)}" ${s.code === code ? 'selected' : ''}>${esc(s.name)} (${esc(s.code)})</option>`).join('')}
            </select>
          </div>
        </div>

        <div class="led-board">
          <div class="led-head">
            <h3>${esc(stationDisplayLabel(code).toUpperCase())} — LIVE BOARD</h3>
            <span style="color:#93c5fd;font-family:monospace;font-size:.82rem;">UPDATED ${new Date().toLocaleTimeString('en-IN', { hour12: false })} IST</span>
          </div>
          <div style="overflow-x:auto">
            <table class="led-table">
              <thead><tr><th>TRAIN NO</th><th>TRAIN NAME</th><th>ROUTE</th><th>SCH TIME</th><th>PF</th><th>STATUS</th></tr></thead>
              <tbody>
                ${rows.map((r) => `
                  <tr>
                    <td><strong>${esc(r.number)}</strong></td>
                    <td>${esc(r.name)}</td>
                    <td>${esc(r.dir)}</td>
                    <td>${esc(r.time)}</td>
                    <td>${r.pf}</td>
                    <td class="${r.delay <= 3 ? 'led-status-on' : 'led-status-del'}">${esc(r.status)}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>

        <div class="multimodal-grid mt-12">
          <div class="mm-box">
            <h4>Station Connectivity <span class="badge-global ch">SBB Style</span></h4>
            <div class="mm-row">${window.RC_ICONS.metro} <span>${esc(links.metro)}</span></div>
            <div class="mm-row">${window.RC_ICONS.car} <span>${esc(links.cab)}</span></div>
            <div class="mm-row">${window.RC_ICONS.bus} <span>${esc(links.bus)}</span></div>
          </div>
          <div class="mm-box">
            <h4>Station Facilities</h4>
            <div class="mm-row">${window.RC_ICONS.wifi} <span>Free High-Speed RailWiFi: ${links.wifi ? 'Available' : 'Limited'}</span></div>
            <div class="mm-row">${window.RC_ICONS.access} <span>Wheelchair ramps, lifts &amp; battery buggies on major platforms</span></div>
            <div class="mm-row">${window.RC_ICONS.utensils} <span>Executive Lounge, Food Court &amp; Water Vending Machines</span></div>
          </div>
        </div>
      </div>
    `;

    document.getElementById('boardStnSelect').addEventListener('change', (e) => {
      state.boardStation = e.target.value;
      renderStationBoardView(root);
    });
  }

  // ===================================================================
  // 12. FARE CALCULATOR, DELAY REPAY (LNER) & CO2 COMPARE (SBB)
  // ===================================================================
  function renderToolsView(root) {
    const gr = window.GLOBAL_RAIL;
    const t = state.tools;
    const rates = { '1A': 3.55, EC: 3.15, '2A': 2.15, '3A': 1.52, '3E': 1.18, CC: 1.68, SL: 0.62, '2S': 0.34 };
    const isAC = ['1A', 'EC', '2A', '3A', '3E', 'CC'].includes(t.calcClass);
    const estBase = Math.max(120, Math.round((t.calcDist * (rates[t.calcClass] || 1.5)) / 5) * 5);
    const estRes = t.calcClass === '1A' || t.calcClass === 'EC' ? 60 : (isAC ? 40 : 20);
    const estTq = t.calcQuota === 'TQ' ? Math.min(isAC ? 500 : 200, Math.round(estBase * 0.3)) : (t.calcQuota === 'PT' ? Math.min(isAC ? 500 : 200, Math.round(estBase * 0.55)) : 0);
    const estGst = isAC ? Math.round((estBase + estRes + estTq) * 0.05) : 0;
    const estTotal = estBase + estRes + estTq + estGst + 45;

    const repay = gr.calcDelayRepay(t.delayFare, t.delayMin);
    const co2 = gr.calcCarbon(t.co2Dist);

    root.innerHTML = `
      <div class="page-container">
        <h2 style="margin:0 0 14px;color:var(--navy)">Fare, Delay Repay &amp; Sustainability Tools</h2>
        <div class="tools-grid">
          <div class="card">
            <div class="card-header"><h3>Fare &amp; GST Estimator <span class="badge-global in">India Style</span></h3></div>
            <div class="card-body">
              <div class="search-form-grid">
                <div class="field full"><label>Distance (km)</label><input id="tlDist" type="number" class="input" min="50" max="4000" value="${t.calcDist}" /></div>
                <div class="field"><label>Class</label>
                  <select id="tlClass" class="select">${Object.keys(rates).map((c) => `<option value="${c}" ${t.calcClass === c ? 'selected' : ''}>${c}</option>`).join('')}</select>
                </div>
                <div class="field"><label>Quota</label>
                  <select id="tlQuota" class="select">
                    <option value="GN" ${t.calcQuota === 'GN' ? 'selected' : ''}>General (GN)</option>
                    <option value="TQ" ${t.calcQuota === 'TQ' ? 'selected' : ''}>Tatkal (TQ)</option>
                    <option value="PT" ${t.calcQuota === 'PT' ? 'selected' : ''}>Premium Tatkal (PT)</option>
                  </select>
                </div>
              </div>
              <div class="mt-12">
                <div class="fare-row"><span>Base Fare</span><span>${formatINR(estBase)}</span></div>
                <div class="fare-row"><span>Reservation + Superfast</span><span>${formatINR(estRes + 45)}</span></div>
                ${estTq ? `<div class="fare-row"><span>Tatkal Surge</span><span>${formatINR(estTq)}</span></div>` : ''}
                <div class="fare-row"><span>GST (5% AC)</span><span>${formatINR(estGst)}</span></div>
                <div class="fare-row total"><span>Estimated Adult Fare</span><span>${formatINR(estTotal)}</span></div>
              </div>
            </div>
          </div>

          <div class="card">
            <div class="card-header"><h3>Delay Repay Calculator <span class="badge-global uk">UK LNER</span></h3></div>
            <div class="card-body">
              <div class="search-form-grid">
                <div class="field"><label>Ticket Fare (₹)</label><input id="drFare" type="number" class="input" min="50" value="${t.delayFare}" /></div>
                <div class="field"><label>Delay (Minutes)</label><input id="drMin" type="number" class="input" min="0" max="600" value="${t.delayMin}" /></div>
              </div>
              <div class="kpi-card green mt-12">
                <div class="kpi-val">${formatINR(repay.refund)} <span style="font-size:.9rem">(${repay.pct}%)</span></div>
                <div class="kpi-lbl">Simulated Refund Credit</div>
              </div>
              <p class="muted mt-8">${esc(repay.note)}</p>
            </div>
          </div>

          <div class="card">
            <div class="card-header"><h3>CO₂ Impact Comparison <span class="badge-global ch">Switzerland SBB</span></h3></div>
            <div class="card-body">
              <div class="field mb-12"><label>Trip Distance (km)</label><input id="co2Dist" type="number" class="input" min="50" max="4000" value="${t.co2Dist}" /></div>
              <div class="fare-row"><span>${window.RC_ICONS.trainSm} Train (Electric Rail)</span><strong style="color:var(--green)">${co2.railKg} kg CO₂</strong></div>
              <div class="fare-row"><span>${window.RC_ICONS.car} Petrol Car</span><span>${co2.carKg} kg CO₂</span></div>
              <div class="fare-row"><span>${window.RC_ICONS.plane} Commercial Flight</span><span style="color:var(--red)">${co2.flightKg} kg CO₂</span></div>
              <div class="kpi-card green mt-12">
                <div class="kpi-val">${co2.savedVsFlight} kg saved</div>
                <div class="kpi-lbl">${co2.pctVsFlight}% Lower Emissions Than Flying</div>
              </div>
            </div>
          </div>

          <div class="card">
            <div class="card-header"><h3>Tatkal &amp; Cancellation Rules Reference</h3></div>
            <div class="card-body">
              <table class="data-table">
                <thead><tr><th>Class</th><th>Flat Cancel Fee (&gt;48h)</th><th>Tatkal Window</th></tr></thead>
                <tbody>
                  <tr><td>1A / EC</td><td>${formatINR(240)}</td><td>10:00 AM IST</td></tr>
                  <tr><td>2A</td><td>${formatINR(200)}</td><td>10:00 AM IST</td></tr>
                  <tr><td>3A / 3E / CC</td><td>${formatINR(180)}</td><td>10:00 AM IST</td></tr>
                  <tr><td>SL</td><td>${formatINR(120)}</td><td>11:00 AM IST</td></tr>
                  <tr><td>2S</td><td>${formatINR(60)}</td><td>11:00 AM IST</td></tr>
                </tbody>
              </table>
              <p class="muted mt-8" style="font-size:.75rem;">Reference slabs simulated inside Tarianis Demo Railway cancellation engine.</p>
            </div>
          </div>
        </div>
      </div>
    `;

    ['tlDist', 'tlClass', 'tlQuota', 'drFare', 'drMin', 'co2Dist'].forEach((id) => {
      document.getElementById(id)?.addEventListener('change', () => {
        state.tools.calcDist = Number(document.getElementById('tlDist').value) || 500;
        state.tools.calcClass = document.getElementById('tlClass').value;
        state.tools.calcQuota = document.getElementById('tlQuota').value;
        state.tools.delayFare = Number(document.getElementById('drFare').value) || 0;
        state.tools.delayMin = Number(document.getElementById('drMin').value) || 0;
        state.tools.co2Dist = Number(document.getElementById('co2Dist').value) || 500;
        renderToolsView(root);
      });
    });
  }

  // ===================================================================
  // 5. PNR STATUS ENQUIRY
  // ===================================================================
  async function lookupPnr(pnr) {
    state.pnrError = null;
    state.pnrResult = null;
    try {
      const res = await api(`/api/pnr/${pnr}`);
      state.pnrResult = res.booking;
    } catch (err) {
      state.pnrError = err.message;
    }
    state.view = 'pnr-status';
    setActiveNav('pnr-status');
    renderView();
  }

  function renderPnrView(root) {
    const b = state.pnrResult;
    root.innerHTML = `
      <div class="page-container">
        <div class="card">
          <div class="card-header"><h2>Passenger Current Status Enquiry (PNR)</h2></div>
          <div class="card-body">
            <form id="pnrForm" class="flex gap-8 wrap items-center">
              <input id="pnrInput" class="input" style="max-width:300px;font-size:1.05rem;letter-spacing:.08em;font-weight:700" maxlength="10" placeholder="Enter 10-digit PNR" value="${esc(b?.pnr || '')}" required />
              <button type="submit" class="btn btn-primary btn-lg">Submit</button>
              <button type="button" class="btn btn-ghost" id="pnrClearBtn">Clear</button>
            </form>
            <div class="chip-row mt-12">
              <span class="muted" style="align-self:center;font-weight:700;">Try Sample PNRs:</span>
              ${(state.meta.samplePnrs || []).map((p) => `<button type="button" class="chip" data-sample-pnr="${esc(p)}">${esc(p)}</button>`).join('')}
            </div>
            ${state.pnrError ? `<p class="error-text mt-12">${esc(state.pnrError)}</p>` : ''}
          </div>
        </div>

        ${b ? `
          <div class="card">
            <div class="card-header">
              <h3>PNR: ${esc(b.pnr)} — ${esc(b.train?.name)} (${esc(b.train?.number)})</h3>
              <span class="ac-code">${esc(b.chart_status)}</span>
            </div>
            <div class="card-body">
              <div class="ers-meta-grid" style="border-radius:4px;border:1px solid var(--border);margin-bottom:14px;">
                <div><small>Date Of Journey</small><strong>${esc(fmtLongDate(b.journey_date))}</strong></div>
                <div><small>From → To</small><strong>${esc(b.from_code)} → ${esc(b.to_code)}</strong></div>
                <div><small>Class / Quota</small><strong>${esc(b.class_code)} / ${esc(b.quota)}</strong></div>
                <div><small>Total Fare</small><strong>${formatINR(b.total_fare)}</strong></div>
              </div>
              <table class="data-table">
                <thead>
                  <tr><th>S.No</th><th>Passenger Name</th><th>Booking Status</th><th>Current Status</th><th>CNF Probability</th></tr>
                </thead>
                <tbody>
                  ${b.passengers.map((p) => `
                    <tr>
                      <td>Passenger ${p.seq}</td>
                      <td><strong>${esc(p.name)}</strong> (${p.age}/${esc(p.gender)})</td>
                      <td>${esc(p.booking_status)}</td>
                      <td><span class="avail-badge ${p.current_status.startsWith('CNF') ? 'available' : (p.current_status === 'CAN' ? 'waitlist' : 'rac')}">${esc(p.current_status)}</span></td>
                      <td><strong>${p.current_status === 'CAN' ? 'Cancelled' : `${p.probability}%`}</strong></td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          </div>
        ` : ''}
      </div>
    `;

    document.getElementById('pnrForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const val = document.getElementById('pnrInput').value.trim();
      if (!/^\d{10}$/.test(val)) return toast('Please enter a valid 10-digit numeric PNR.', 'error');
      lookupPnr(val);
    });
    document.getElementById('pnrClearBtn').addEventListener('click', () => {
      state.pnrResult = null;
      state.pnrError = null;
      renderPnrView(root);
    });
    root.querySelectorAll('[data-sample-pnr]').forEach((btn) => {
      btn.addEventListener('click', () => lookupPnr(btn.dataset.samplePnr));
    });
  }

  // ===================================================================
  // 6. TRAIN SCHEDULE / ROUTE LOOKUP
  // ===================================================================
  async function lookupSchedule(trainNumber) {
    try {
      const res = await api(`/api/trains/${trainNumber}/schedule`);
      state.scheduleResult = res;
      state.view = 'train-schedule';
      setActiveNav('train-schedule');
      renderView();
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  function renderScheduleView(root) {
    const s = state.scheduleResult;
    root.innerHTML = `
      <div class="page-container">
        <div class="card">
          <div class="card-header"><h2>Train Schedule / Route Lookup</h2></div>
          <div class="card-body">
            <form id="schedForm" class="flex gap-8 wrap items-center">
              <select id="schedSelect" class="select" style="max-width:440px">
                ${state.trainsCatalog.map((t) => `
                  <option value="${esc(t.number)}" ${s?.train?.number === t.number ? 'selected' : ''}>
                    ${esc(t.number)} — ${esc(t.name)} (${esc(t.origin)} → ${esc(t.destination)})
                  </option>
                `).join('')}
              </select>
              <button type="submit" class="btn btn-primary">View Schedule</button>
            </form>
          </div>
        </div>
        ${s ? renderScheduleCard(s) : '<div class="card"><div class="card-body empty-state">Select a train above to view its full route, halts, platforms, and distances.</div></div>'}
      </div>
    `;

    document.getElementById('schedForm').addEventListener('submit', (e) => {
      e.preventDefault();
      lookupSchedule(document.getElementById('schedSelect').value);
    });
  }

  function renderScheduleCard(s) {
    return `
      <div class="card">
        <div class="card-header">
          <h3>${esc(s.train.number)} — ${esc(s.train.name)} (${esc(s.train.type)})</h3>
          <div class="runs-on">
            <span>Avg Speed: <strong>${s.train.avg_speed_kmph} km/h</strong></span>
            ${DAY_LETTERS.map((l, i) => `<span class="day-dot ${s.train.runDaysList.includes(i + 1) ? 'on' : ''}">${l}</span>`).join('')}
          </div>
        </div>
        <div class="card-body" style="padding:0;">
          <div class="tl-row" style="background:var(--navy-soft);font-weight:800;font-size:.75rem;color:var(--navy);">
            <div>Code</div><div></div><div>Station Name</div><div>Arrival</div><div>Departure</div><div class="tl-hide-sm">Halt</div><div class="tl-hide-sm">Dist (km)</div><div>Day / PF</div>
          </div>
          <div class="route-timeline">
            ${s.stops.map((st, idx) => {
              const endpoint = idx === 0 || idx === s.stops.length - 1;
              return `
                <div class="tl-row ${endpoint ? 'endpoint' : ''}">
                  <div><span class="ac-code">${esc(st.station_code)}</span></div>
                  <div><div class="tl-dot"></div></div>
                  <div><strong>${esc(st.station_name)}</strong><div class="muted" style="font-size:.73rem">${esc(st.city)}, ${esc(st.state)}</div></div>
                  <div>${esc(st.arrival_time)}</div>
                  <div>${esc(st.departure_time)}</div>
                  <div class="tl-hide-sm">${st.halt_min ? `${st.halt_min} min` : '—'}</div>
                  <div class="tl-hide-sm">${st.distance_km} km</div>
                  <div>Day ${st.day_num} / PF ${esc(st.platform)}</div>
                </div>
              `;
            }).join('')}
          </div>
        </div>
      </div>
    `;
  }

  async function openScheduleModal(trainNumber) {
    openModal('Train Schedule', '<div class="muted">Loading schedule…</div>');
    try {
      const s = await api(`/api/trains/${trainNumber}/schedule`);
      openModal(`${s.train.number} — ${s.train.name}`, renderScheduleCard(s));
    } catch (err) {
      openModal('Schedule Error', `<p class="error-text">${esc(err.message)}</p>`);
    }
  }

  // ===================================================================
  // 7. CHARTS / VACANCY VIEW
  // ===================================================================
  function renderChartsView(root) {
    const c = state.chartsResult;
    root.innerHTML = `
      <div class="page-container">
        <div class="card">
          <div class="card-header"><h2>Reservation Charts — Coach Vacancy (Demo)</h2></div>
          <div class="card-body">
            <form id="chartForm" class="flex gap-8 wrap items-end">
              <div class="field" style="min-width:300px;flex:1">
                <label>Train Number / Name</label>
                <select id="chartTrain" class="select">
                  ${state.trainsCatalog.map((t) => `<option value="${esc(t.number)}" ${c?.train?.number === t.number ? 'selected' : ''}>${esc(t.number)} — ${esc(t.name)}</option>`).join('')}
                </select>
              </div>
              <div class="field">
                <label>Journey Date</label>
                <input id="chartDate" type="date" class="input" value="${esc(c?.date || todayISO(0))}" min="${todayISO(0)}" max="${todayISO(14)}" />
              </div>
              <button type="submit" class="btn btn-primary">Get Vacant Berths</button>
            </form>
          </div>
        </div>

        ${c ? `
          <div class="card">
            <div class="card-header">
              <h3>${esc(c.train.number)} — ${esc(c.train.name)} | ${esc(fmtLongDate(c.date))}</h3>
              <span class="ac-code">${esc(c.chartStatus)}</span>
            </div>
            <div class="card-body">
              ${c.classes.map((cls) => `
                <div class="mb-12">
                  <div class="flex justify-between items-center mb-8">
                    <strong style="color:var(--navy)">${esc(cls.label)}</strong>
                    <span class="avail-badge ${cls.totalVacant > 0 ? 'available' : 'waitlist'}">${cls.totalVacant} Total Vacant Berths</span>
                  </div>
                  <div class="coach-grid">
                    ${cls.coaches.map((co) => {
                      const pct = Math.min(100, Math.round((co.vacantBerths / co.capacity) * 100));
                      return `
                        <div class="coach-box">
                          <div class="flex justify-between"><span class="coach-name">${esc(co.coach)}</span><span class="muted">${co.vacantBerths}/${co.capacity}</span></div>
                          <div class="coach-bar"><span style="width:${pct}%"></span></div>
                          <div class="muted" style="font-size:.72rem">${co.vacantBerths ? `Sample Berths: ${esc(co.sampleBerths.join(', '))}` : 'Full'}</div>
                        </div>
                      `;
                    }).join('')}
                  </div>
                </div>
              `).join('')}
            </div>
          </div>
        ` : ''}
      </div>
    `;

    document.getElementById('chartForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const res = await api(`/api/charts/vacancy?train=${document.getElementById('chartTrain').value}&date=${document.getElementById('chartDate').value}`);
        state.chartsResult = res;
        renderChartsView(root);
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  }

  // ===================================================================
  // 8. MY BOOKINGS & CANCELLATION
  // ===================================================================
  async function loadMyBookings() {
    try {
      const res = await api('/api/bookings');
      state.myBookings = res.bookings || [];
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  function renderMyBookingsView(root) {
    if (!state.user) {
      root.innerHTML = `<div class="page-container"><div class="card"><div class="card-body empty-state"><h3>Sign in required</h3><p>Please sign in to view your bookings and manage cancellations.</p><button class="btn btn-primary mt-12" id="bkLoginPrompt">Sign In</button></div></div></div>`;
      document.getElementById('bkLoginPrompt')?.addEventListener('click', () => openAuthModal('login', () => navigate('my-bookings')));
      return;
    }

    const today = todayISO(0);
    const filtered = state.myBookings.filter((b) => {
      if (state.myBookingsTab === 'cancelled') return b.status === 'CANCELLED' || b.status === 'PARTIAL CAN';
      if (state.myBookingsTab === 'past') return b.journey_date < today && b.status !== 'CANCELLED';
      return b.journey_date >= today && b.status !== 'CANCELLED';
    });

    root.innerHTML = `
      <div class="page-container">
        <div class="flex justify-between items-center mb-12 wrap gap-8">
          <h2 style="margin:0;color:var(--navy)">My Bookings (${state.myBookings.length})</h2>
          <button type="button" class="btn btn-primary btn-sm" data-nav="train-search">+ New Ticket</button>
        </div>
        <div class="tabs">
          <button type="button" class="tab-btn ${state.myBookingsTab === 'upcoming' ? 'active' : ''}" data-bk-tab="upcoming">Upcoming Journeys</button>
          <button type="button" class="tab-btn ${state.myBookingsTab === 'past' ? 'active' : ''}" data-bk-tab="past">Past Journeys</button>
          <button type="button" class="tab-btn ${state.myBookingsTab === 'cancelled' ? 'active' : ''}" data-bk-tab="cancelled">Cancelled / Refunds</button>
        </div>

        ${filtered.length ? filtered.map((b) => `
          <div class="card">
            <div class="card-header">
              <div>
                <strong>${esc(b.train?.name)} (${esc(b.train?.number)})</strong>
                <span class="muted" style="margin-left:8px;">PNR: <strong style="color:var(--navy)">${esc(b.pnr)}</strong></span>
              </div>
              <span class="avail-badge ${b.status === 'CNF' ? 'available' : (b.status === 'CANCELLED' ? 'waitlist' : 'rac')}">${esc(b.status)}</span>
            </div>
            <div class="card-body">
              <div class="flex justify-between wrap gap-8 items-center">
                <div>
                  <strong>${esc(b.from_code)} (${esc(b.departureTime)}) → ${esc(b.to_code)} (${esc(b.arrivalTime)})</strong>
                  <div class="muted">${esc(fmtLongDate(b.journey_date))} • ${esc(b.class_code)} • Quota: ${esc(b.quota)} • ${b.passengers.length} pax</div>
                  ${b.refund_amount > 0 ? `<div style="color:var(--green);font-weight:700;font-size:.83rem;margin-top:3px;">Refund Credited/Initiated: ${formatINR(b.refund_amount)}</div>` : ''}
                </div>
                <div class="flex gap-8 wrap">
                  <strong style="align-self:center;font-size:1.05rem;color:var(--navy)">${formatINR(b.total_fare)}</strong>
                  <button type="button" class="btn btn-outline btn-sm" data-view-ers="${esc(b.pnr)}">View e-Ticket</button>
                  ${b.status !== 'CANCELLED' ? `<button type="button" class="btn btn-danger btn-sm" data-cancel-pnr="${esc(b.pnr)}">Cancel</button>` : ''}
                </div>
              </div>
            </div>
          </div>
        `).join('') : `
          <div class="card"><div class="card-body empty-state"><h3>No bookings in this tab</h3><p class="muted">Search trains and book a demo ticket to see it appear here.</p></div></div>
        `}
      </div>
    `;

    root.querySelectorAll('[data-bk-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.myBookingsTab = btn.dataset.bkTab;
        renderMyBookingsView(root);
      });
    });
    root.querySelectorAll('[data-view-ers]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.lastTicket = state.myBookings.find((x) => x.pnr === btn.dataset.viewErs);
        navigate('ticket');
      });
    });
    root.querySelectorAll('[data-cancel-pnr]').forEach((btn) => {
      btn.addEventListener('click', () => openCancelModal(btn.dataset.cancelPnr));
    });
  }

  function openCancelModal(pnr) {
    const b = state.myBookings.find((x) => x.pnr === pnr);
    if (!b) return;
    const activePax = b.passengers.filter((p) => p.current_status !== 'CAN');
    const html = `
      <p class="muted mb-12">Select passengers to cancel for PNR <strong>${esc(b.pnr)}</strong> (${esc(b.train?.name)}). Seats will be restored to demo inventory.</p>
      <form id="cancelPaxForm">
        ${activePax.map((p) => `
          <label class="check-item" style="padding:8px;border:1px solid var(--border-light);border-radius:4px;margin-bottom:6px;">
            <input type="checkbox" name="paxId" value="${p.id}" checked />
            <span><strong>${esc(p.name)}</strong> (${p.age}/${esc(p.gender)}) — ${esc(p.current_status)} • Fare: ${formatINR(p.fare)}</span>
          </label>
        `).join('')}
        <div class="flex justify-between mt-16">
          <button type="button" class="btn btn-ghost" id="closeCancelModal">Keep Ticket</button>
          <button type="submit" class="btn btn-danger">Confirm Cancellation</button>
        </div>
      </form>
    `;
    openModal(`Cancel Ticket — PNR ${pnr}`, html, true);
    document.getElementById('closeCancelModal').addEventListener('click', closeModal);
    document.getElementById('cancelPaxForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const ids = [...e.target.querySelectorAll('input[name="paxId"]:checked')].map((i) => Number(i.value));
      if (!ids.length) return toast('Select at least one passenger to cancel.', 'error');
      try {
        const res = await api(`/api/bookings/${pnr}/cancel`, {
          method: 'POST',
          body: JSON.stringify({ passengerIds: ids }),
        });
        state.user = res.user;
        renderHeaderAuth();
        closeModal();
        toast(`Cancelled! Refund: ${formatINR(res.refundAdded)} (Fee: ${formatINR(res.cancellationFee)})`, 'success');
        await loadMyBookings();
        renderMyBookingsView(document.getElementById('appRoot'));
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  }

  // ===================================================================
  // 9. PROFILE & MASTER LIST
  // ===================================================================
  async function loadMasterPassengers() {
    if (!state.user) return;
    try {
      const res = await api('/api/master-passengers');
      state.masterPassengers = res.passengers || [];
    } catch (err) {
      console.error(err);
    }
  }

  function renderProfileView(root) {
    const u = state.user;
    if (!u) return navigate('train-search');
    root.innerHTML = `
      <div class="page-container">
        <div class="booking-layout">
          <div>
            <div class="card">
              <div class="card-header"><h3>Master List (Saved Passengers)</h3></div>
              <div class="card-body">
                <form id="mpAddForm" class="search-form-grid mb-12">
                  <div class="field"><label>Full Name</label><input id="mpName" class="input" required placeholder="Traveler name" /></div>
                  <div class="field"><label>Age</label><input id="mpAge" class="input" type="number" min="1" max="120" required value="30" /></div>
                  <div class="field"><label>Gender</label>
                    <select id="mpGender" class="select"><option value="M">Male</option><option value="F">Female</option><option value="T">Transgender</option></select>
                  </div>
                  <div class="field"><label>Berth Preference</label>
                    <select id="mpBerth" class="select">${BERTH_PREFS.map((bp) => `<option value="${bp.code}">${esc(bp.label)}</option>`).join('')}</select>
                  </div>
                  <div class="field full"><button type="submit" class="btn btn-primary">+ Save to Master List</button></div>
                </form>

                <table class="data-table">
                  <thead><tr><th>Name</th><th>Age/Sex</th><th>Berth Pref</th><th>Meal</th><th></th></tr></thead>
                  <tbody>
                    ${state.masterPassengers.length ? state.masterPassengers.map((mp) => `
                      <tr>
                        <td><strong>${esc(mp.name)}</strong></td>
                        <td>${mp.age} / ${esc(mp.gender)}</td>
                        <td>${esc(mp.berth_pref)}</td>
                        <td>${esc(mp.food_pref)}</td>
                        <td><button type="button" class="btn btn-danger btn-sm" data-del-mp="${mp.id}">Remove</button></td>
                      </tr>
                    `).join('') : '<tr><td colspan="5" class="muted">No saved passengers yet.</td></tr>'}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <aside>
            <div class="card">
              <div class="card-header"><h3>My Demo Account</h3></div>
              <div class="card-body">
                <p><strong>${esc(u.full_name)}</strong><br/><span class="muted">@${esc(u.username)}</span></p>
                <div class="fare-row"><span>Email</span><span>${esc(u.email)}</span></div>
                <div class="fare-row"><span>Mobile</span><span>${esc(u.phone)}</span></div>
                <div class="fare-row total"><span>Demo RailWallet</span><span>${formatINR(u.wallet_balance)}</span></div>
                <button type="button" class="btn btn-outline btn-sm mt-12" style="width:100%" data-nav="my-bookings">View My Bookings</button>
              </div>
            </div>
          </aside>
        </div>
      </div>
    `;

    document.getElementById('mpAddForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await api('/api/master-passengers', {
          method: 'POST',
          body: JSON.stringify({
            name: document.getElementById('mpName').value.trim(),
            age: Number(document.getElementById('mpAge').value),
            gender: document.getElementById('mpGender').value,
            berthPref: document.getElementById('mpBerth').value,
            foodPref: 'VEG',
          }),
        });
        toast('Passenger saved to Master List.', 'success');
        await loadMasterPassengers();
        renderProfileView(root);
      } catch (err) {
        toast(err.message, 'error');
      }
    });

    root.querySelectorAll('[data-del-mp]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await api(`/api/master-passengers/${btn.dataset.delMp}`, { method: 'DELETE' });
        await loadMasterPassengers();
        renderProfileView(root);
      });
    });
  }

  // ===================================================================
  // Modals (Auth, Alerts, Schedule)
  // ===================================================================
  function openModal(title, bodyHtml, narrow = false) {
    const backdrop = document.getElementById('modalRoot');
    backdrop.innerHTML = `
      <div class="modal-panel ${narrow ? 'narrow' : ''}">
        <div class="modal-head">
          <h3>${esc(title)}</h3>
          <button type="button" class="modal-close" id="modalCloseBtn" aria-label="Close">×</button>
        </div>
        <div class="modal-body">${bodyHtml}</div>
      </div>
    `;
    backdrop.classList.remove('hidden');
    document.getElementById('modalCloseBtn').addEventListener('click', closeModal);
  }

  function closeModal() {
    const backdrop = document.getElementById('modalRoot');
    backdrop.classList.add('hidden');
    backdrop.innerHTML = '';
  }

  function openAlertsModal() {
    const html = (state.meta.alerts || []).map((a) => `
      <div style="border-left:4px solid ${a.severity === 'warning' ? 'var(--saffron)' : (a.severity === 'success' ? 'var(--green)' : 'var(--navy)')};padding:10px 12px;background:#f8fafd;margin-bottom:10px;border-radius:4px;">
        <strong>${esc(a.title)}</strong>
        <div class="muted mt-8">${esc(a.message)}</div>
      </div>
    `).join('');
    openModal('Service Alerts & Demo Notices', html || '<p class="muted">No active alerts.</p>', true);
  }

  function openAuthModal(mode = 'login', onSuccess = null) {
    const isReg = mode === 'register';
    const html = `
      <div class="tabs">
        <button type="button" class="tab-btn ${!isReg ? 'active' : ''}" id="tabLogin">Sign In</button>
        <button type="button" class="tab-btn ${isReg ? 'active' : ''}" id="tabRegister">Register</button>
      </div>
      ${!isReg ? `
        <form id="loginForm" class="search-form-grid" style="grid-template-columns:1fr">
          <div class="field"><label>Username or Email</label><input id="loginUser" class="input" required placeholder="demo_user" /></div>
          <div class="field"><label>Password</label><input id="loginPass" class="input" type="password" required placeholder="demo1234" /></div>
          <div class="alert-strip" style="margin:0;padding:8px 10px;font-size:.78rem;">
            <span>Local Demo: <code>demo_user</code> / <code>demo1234</code></span>
            <button type="button" class="btn btn-outline btn-sm" id="fillDemoBtn">Fill Demo</button>
          </div>
          <button type="submit" class="btn btn-primary btn-lg">Sign In</button>
        </form>
      ` : `
        <form id="registerForm" class="search-form-grid" style="grid-template-columns:1fr">
          <div class="field"><label>Username</label><input id="regUser" class="input" required placeholder="rahul_99" /></div>
          <div class="field"><label>Full Name</label><input id="regName" class="input" required placeholder="Rahul Verma" /></div>
          <div class="field"><label>Email</label><input id="regEmail" class="input" type="email" required placeholder="rahul@example.com" /></div>
          <div class="field"><label>Mobile (10 digits)</label><input id="regPhone" class="input" required maxlength="10" placeholder="9876543210" /></div>
          <div class="field"><label>Password (min 6 chars)</label><input id="regPass" class="input" type="password" required minlength="6" /></div>
          <button type="submit" class="btn btn-primary btn-lg">Create Demo Account</button>
        </form>
      `}
      <p class="muted mt-12" style="font-size:.75rem;text-align:center;">
        Accounts are stored locally in SQLite with salted scrypt hashing. Do not reuse real passwords.
      </p>
    `;
    openModal(isReg ? 'Create Local Demo Account' : 'Sign In to Tarianis Demo Railway', html, true);

    document.getElementById('tabLogin').addEventListener('click', () => openAuthModal('login', onSuccess));
    document.getElementById('tabRegister').addEventListener('click', () => openAuthModal('register', onSuccess));
    document.getElementById('fillDemoBtn')?.addEventListener('click', () => {
      document.getElementById('loginUser').value = 'demo_user';
      document.getElementById('loginPass').value = 'demo1234';
    });

    document.getElementById('loginForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const res = await api('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({
            username: document.getElementById('loginUser').value.trim(),
            password: document.getElementById('loginPass').value,
          }),
        });
        state.user = res.user;
        renderHeaderAuth();
        closeModal();
        toast(`Welcome, ${res.user.full_name}!`, 'success');
        if (onSuccess) onSuccess();
      } catch (err) {
        toast(err.message, 'error');
      }
    });

    document.getElementById('registerForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const res = await api('/api/auth/register', {
          method: 'POST',
          body: JSON.stringify({
            username: document.getElementById('regUser').value.trim(),
            fullName: document.getElementById('regName').value.trim(),
            email: document.getElementById('regEmail').value.trim(),
            phone: document.getElementById('regPhone').value.trim(),
            password: document.getElementById('regPass').value,
          }),
        });
        state.user = res.user;
        renderHeaderAuth();
        closeModal();
        toast(`Account created! ₹25,000 Demo RailWallet credited.`, 'success');
        if (onSuccess) onSuccess();
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  }

  // ===================================================================
  // Bootstrap
  // ===================================================================
  async function init() {
    document.getElementById('brandEmblem').innerHTML = window.RC_ICONS.emblem;
    updateClock();
    setInterval(updateClock, 1000);

    // Accessibility, Currency & Theme buttons
    document.getElementById('fontDec').addEventListener('click', () => applyFontScale(state.fontScale - 0.08));
    document.getElementById('fontReset').addEventListener('click', () => applyFontScale(1));
    document.getElementById('fontInc').addEventListener('click', () => applyFontScale(state.fontScale + 0.08));
    document.getElementById('contrastToggle').addEventListener('click', () => document.body.classList.toggle('high-contrast'));
    document.getElementById('darkModeToggle')?.addEventListener('click', () => {
      document.body.classList.toggle('dark-mode');
      try { localStorage.setItem('ti_dark', document.body.classList.contains('dark-mode') ? '1' : '0'); } catch { /* ignore */ }
    });
    try {
      if (localStorage.getItem('ti_dark') === '1') document.body.classList.add('dark-mode');
    } catch { /* ignore */ }
    document.getElementById('currencySelect')?.addEventListener('change', (e) => {
      window.GLOBAL_RAIL.setCurrency(e.target.value);
      toast(`Currency switched to ${e.target.value}`, 'info');
      renderView();
    });
    document.getElementById('alertsBtn').addEventListener('click', openAlertsModal);

    // Global delegated nav & footer quick route links
    document.body.addEventListener('click', (e) => {
      const navEl = e.target.closest('[data-nav]');
      if (navEl) {
        e.preventDefault();
        navigate(navEl.getAttribute('data-nav'));
        return;
      }
      const qr = e.target.closest('[data-quick-route]');
      if (qr) {
        e.preventDefault();
        const [from, to] = qr.getAttribute('data-quick-route').split(':');
        runTrainSearch({ from, fromLabel: stationDisplayLabel(from), to, toLabel: stationDisplayLabel(to), date: todayISO(1), flexible: true });
      }
    });

    // Close modal on backdrop click or Escape
    document.getElementById('modalRoot').addEventListener('click', (e) => {
      if (e.target.id === 'modalRoot') closeModal();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeModal();
    });

    // Detect live Node API vs Cloudflare Pages static browser adapter
    await detectApiMode();

    // Load initial data in parallel
    try {
      const [meta, stationsRes, trainsRes, authRes] = await Promise.all([
        api('/api/meta'),
        api('/api/stations'),
        api('/api/trains'),
        api('/api/auth/me'),
      ]);
      state.meta = meta;
      state.stations = stationsRes.stations || [];
      state.trainsCatalog = trainsRes.trains || [];
      state.user = authRes.user || null;
      state.search.fromLabel = stationDisplayLabel(state.search.from);
      state.search.toLabel = stationDisplayLabel(state.search.to);
    } catch (err) {
      toast(`Failed to load backend data: ${err.message}`, 'error');
    }

    renderHeaderAuth();
    renderView();
  }

  document.addEventListener('DOMContentLoaded', init);
})();
