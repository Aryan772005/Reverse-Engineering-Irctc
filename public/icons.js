'use strict';

window.RC_ICONS = {
  emblem: `
    <svg viewBox="0 0 44 44" width="40" height="40" aria-hidden="true">
      <circle cx="22" cy="22" r="20" fill="#213d77" stroke="#fb792b" stroke-width="2.5"/>
      <path d="M12 26 L16 14 L28 14 L32 26 Z" fill="#ffffff"/>
      <rect x="16.5" y="16.5" width="11" height="5.5" rx="1.5" fill="#213d77"/>
      <circle cx="17" cy="24" r="1.4" fill="#fb792b"/>
      <circle cx="27" cy="24" r="1.4" fill="#fb792b"/>
      <path d="M14 29 L11 33 M30 29 L33 33 M14 31 H30" stroke="#fb792b" stroke-width="2.2" stroke-linecap="round"/>
    </svg>
  `,
  swap: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 16V4m0 0L3 8m4-4l4 4m6 0v12m0 0l4-4m-4 4l-4-4"/></svg>`,
  train: `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3" width="16" height="16" rx="2"/><path d="M4 11h16M12 3v8M8 19l-2 3M16 19l2 3"/><circle cx="8" cy="15" r="1"/><circle cx="16" cy="15" r="1"/></svg>`,
  search: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>`,
  calendar: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>`,
  pin: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>`,
  refresh: `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M23 4v6h-6M1 20v-6h6"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/></svg>`,
  check: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`,
  user: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>`,
  print: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>`,
  qr: (seed = 'RC2026') => {
    let h = 2166136261;
    for (let i = 0; i < seed.length; i++) {
      h ^= seed.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    const cells = [];
    const size = 11;
    const drawFinder = (ox, oy) => {
      for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 3; c++) {
          const fill = (r === 1 && c === 1) ? '#213d77' : (r === 0 || r === 2 || c === 0 || c === 2 ? '#213d77' : '#fff');
          cells.push(`<rect x="${(ox + c) * 8}" y="${(oy + r) * 8}" width="8" height="8" fill="${fill}"/>`);
        }
      }
    };
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        const inFinder = (r < 3 && c < 3) || (r < 3 && c >= size - 3) || (r >= size - 3 && c < 3);
        if (inFinder) continue;
        h ^= (r * 31 + c * 17);
        h = Math.imul(h, 16777619);
        if (((h >>> 0) % 10) < 5) {
          cells.push(`<rect x="${c * 8}" y="${r * 8}" width="8" height="8" fill="#213d77"/>`);
        }
      }
    }
    drawFinder(0, 0);
    drawFinder(size - 3, 0);
    drawFinder(0, size - 3);
    return `<svg viewBox="0 0 ${size * 8} ${size * 8}" width="88" height="88" style="border:4px solid #fff;background:#fff;border-radius:4px;box-shadow:0 1px 4px rgba(0,0,0,.15)" aria-label="Demo Ticket QR">${cells.join('')}</svg>`;
  },
};
