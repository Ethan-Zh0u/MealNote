import React from 'react';

const WASH = { fill: 'currentColor', fillOpacity: 0.14, stroke: 'none' };

const ICONS = {
  food: (
    <>
      <path {...WASH} d="M5.4 11.5c1.6-2.1 4.1-2.7 6.6-2.7s5 .6 6.6 2.7Z" />
      <path {...WASH} d="M4 11.5h16c0 4.2-3.5 7.6-8 7.6s-8-3.4-8-7.6Z" />
      <path d="M4 11.5h16c0 4.2-3.5 7.6-8 7.6s-8-3.4-8-7.6Z" />
      <path d="M9.4 19.6h5.2" />
      <path d="M5.6 11.3c1.7-1.9 4-2.5 6.4-2.5" opacity="0.55" />
      <path d="M10 3.4c-.9 1 .9 1.9 0 3" />
      <path d="M14 3.9c-.9 1 .9 1.9 0 3" />
    </>
  ),
  drinks: (
    <>
      <path {...WASH} d="M7.2 11c1.6.6 3.2.6 4.8 0s3.2-.6 4.8 0l-.95 8.1a1 1 0 0 1-1 .9H9.15a1 1 0 0 1-1-.9Z" />
      <path d="M6.5 7.5h11l-1.3 11.6a1.6 1.6 0 0 1-1.6 1.4H9.4a1.6 1.6 0 0 1-1.6-1.4Z" />
      <path d="M7.2 11c1.6.6 3.2.6 4.8 0s3.2-.6 4.8 0" />
      <rect x="9" y="13" width="2.6" height="2.6" rx="0.6" transform="rotate(-12 10.3 14.3)" opacity="0.7" />
      <path d="M13.4 14 16.2 3.2l2.3.6" />
    </>
  ),
  water: (
    <>
      <path {...WASH} d="M12 3.2c3 3.6 6 7 6 10.6a6 6 0 0 1-12 0c0-3.6 3-7 6-10.6Z" />
      <path d="M12 3.2c3 3.6 6 7 6 10.6a6 6 0 0 1-12 0c0-3.6 3-7 6-10.6Z" />
      <path d="M9.1 14.1a3 3 0 0 0 2.3 2.9" />
    </>
  ),
  supplements: (
    <>
      <g transform="rotate(-35 12 12)">
        <path {...WASH} d="M7.25 8.75H12v6.5H7.25a3.25 3.25 0 0 1 0-6.5Z" />
        <rect x="4" y="8.75" width="16" height="6.5" rx="3.25" />
        <path d="M12 8.75v6.5" />
        <path d="M6.9 10.9h2.4" opacity="0.6" />
      </g>
      <path d="M18.6 4.2v1.6M17.8 5h1.6" opacity="0.6" />
    </>
  ),
  capture: (
    <>
      <circle {...WASH} cx="13" cy="13.3" r="3.6" />
      <rect x="3" y="7" width="18" height="12.5" rx="2.6" />
      <path d="M7 7l1.2-2.2h3.2L12.6 7" />
      <circle cx="13" cy="13.3" r="3.6" />
      <path d="M11.4 12.2a1.9 1.9 0 0 1 1.6-1.1" />
      <rect x="5.2" y="9.3" width="2.6" height="1.6" rx="0.5" />
      <path d="M17.4 5.5h2" />
    </>
  ),
  usuals: (
    <>
      <path {...WASH} d="M7 3.5h10a1 1 0 0 1 1 1v15.3l-6-3.6-6 3.6V4.5a1 1 0 0 1 1-1Z" />
      <path d="M7 3.5h10a1 1 0 0 1 1 1v15.3l-6-3.6-6 3.6V4.5a1 1 0 0 1 1-1Z" />
      <circle cx="12" cy="8.2" r="1.15" fill="currentColor" stroke="none" />
      <path d="M9.2 12.1h5.6" strokeDasharray="0.1 2" />
    </>
  ),
  manual: (
    <>
      <path {...WASH} d="M10.5 16l1.2-4.8 6.6-6.6a1.7 1.7 0 0 1 2.4 2.4l-6.6 6.6Z" />
      <path d="M10.5 16l1.2-4.8 6.6-6.6a1.7 1.7 0 0 1 2.4 2.4l-6.6 6.6Z" />
      <path d="M10.5 16l2.6-2.6" />
      <circle cx="13.6" cy="12.9" r="0.55" fill="currentColor" stroke="none" />
      <path d="M3.5 19.6c2.5-1.6 4.6-1.8 6.4-.6s3.6 1.2 5.6-.3" />
    </>
  ),
  evidence: (
    <>
      <path {...WASH} d="M16.6 7.2h3.9v12.3l-1.3-.9-1.3.9-1.3-.9" />
      <path d="M16.6 7.2h3.9v12.3l-1.3-.9-1.3.9-1.3-.9" />
      <path d="M18.2 10.2h.9M18.2 12.7h.9" />
      <g transform="rotate(-7 10.5 12)">
        <rect x="4" y="4.6" width="13" height="15" rx="1.6" />
        <rect {...WASH} x="6" y="6.6" width="9" height="8.4" rx=".8" />
        <rect x="6" y="6.6" width="9" height="8.4" rx=".8" />
        <ellipse cx="10.5" cy="11.6" rx="2.6" ry="1.5" />
        <path d="M9.4 10.6c.5-.9 1.7-.9 2.2 0" />
        <path d="M7.4 17.3h3.2" />
      </g>
    </>
  ),
  label: (
    <>
      <path d="M3.5 8V5.6a2.1 2.1 0 0 1 2.1-2.1H8" />
      <path d="M16 3.5h2.4a2.1 2.1 0 0 1 2.1 2.1V8" />
      <path d="M20.5 16v2.4a2.1 2.1 0 0 1-2.1 2.1H16" />
      <path d="M8 20.5H5.6a2.1 2.1 0 0 1-2.1-2.1V16" />
      <rect {...WASH} x="7.4" y="6.4" width="9.2" height="11.2" rx="1.3" />
      <rect x="7.4" y="6.4" width="9.2" height="11.2" rx="1.3" />
      <path d="M9.2 8.9h3.4" />
      <path d="M7.4 10.6h9.2" />
      <path d="M9.2 12.6h5.6M9.2 14.4h5.6M9.2 16h3.2" strokeWidth="1.1" />
    </>
  ),
};

export function LogIcon({ icon, size = 22 }) {
  const glyph = ICONS[icon] ?? ICONS.food;
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {glyph}
    </svg>
  );
}
