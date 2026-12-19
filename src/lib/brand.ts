const logoSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#2563EB"/>
      <stop offset="0.48" stop-color="#7C3AED"/>
      <stop offset="1" stop-color="#EC4899"/>
    </linearGradient>
    <radialGradient id="h" cx="0.25" cy="0.15" r="0.85">
      <stop offset="0" stop-color="#FFFFFF" stop-opacity="0.38"/>
      <stop offset="1" stop-color="#FFFFFF" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="128" height="128" rx="32" fill="url(#g)"/>
  <rect width="128" height="128" rx="32" fill="url(#h)"/>
  <path d="M91 39c-6-7-15-11-26-11-17 0-29 9-29 23 0 13 9 19 25 22 11 2 15 5 15 10 0 6-6 10-15 10-10 0-18-4-24-11l-9 11c8 9 19 14 33 14 18 0 31-9 31-25 0-13-9-19-26-22-11-2-15-5-15-10 0-5 5-8 13-8 8 0 15 3 20 8l7-11z" fill="#FFFFFF"/>
  <circle cx="92" cy="92" r="11" fill="#38BDF8"/>
  <path d="M92 86v6l4 3" fill="none" stroke="#FFFFFF" stroke-width="2.5" stroke-linecap="round"/>
</svg>`;

export const SHOPIQ_LOGO = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(logoSvg)}`;

export const LANDING_LANGUAGES: { code: string; label: string }[] = [
  { code: 'English', label: 'English' },
  { code: 'Tamil', label: 'தமிழ்' },
  { code: 'Hindi', label: 'हिन्दी' },
  { code: 'Telugu', label: 'తెలుగు' },
  { code: 'Malayalam', label: 'മലയാളം' },
  { code: 'Kannada', label: 'ಕನ್ನಡ' },
  { code: 'Marathi', label: 'मराठी' },
  { code: 'Bengali', label: 'বাংলা' },
  { code: 'Gujarati', label: 'ગુજરાતી' },
  { code: 'Punjabi', label: 'ਪੰਜਾਬੀ' },
  { code: 'Odia', label: 'ଓଡ଼ିଆ' },
  { code: 'Assamese', label: 'অসমীয়া' },
  { code: 'Urdu', label: 'اردو' },
];
