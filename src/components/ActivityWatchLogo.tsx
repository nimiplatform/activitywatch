import React from 'react';

interface ActivityWatchLogoProps {
  readonly className?: string;
  readonly size?: number;
}

export const ActivityWatchLogo: React.FC<ActivityWatchLogoProps> = ({
  className = '',
  size = 32,
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 64 64"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    <defs>
      <linearGradient id="awLogoBg" x1="8" y1="6" x2="56" y2="58" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#0f172a" />
        <stop offset="100%" stopColor="#134e4a" />
      </linearGradient>
      <linearGradient id="awLogoSweep" x1="32" y1="16" x2="50" y2="36" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#2dd4bf" stopOpacity="0.72" />
        <stop offset="100%" stopColor="#10b981" stopOpacity="0.06" />
      </linearGradient>
      <linearGradient id="awLogoRing" x1="14" y1="14" x2="50" y2="50" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#5eead4" />
        <stop offset="100%" stopColor="#10b981" />
      </linearGradient>
    </defs>
    <rect x="3" y="3" width="58" height="58" rx="15" fill="url(#awLogoBg)" stroke="#1e293b" strokeWidth="1.5" />
    <rect x="27" y="8" width="10" height="4" rx="2" fill="#2dd4bf" />
    <rect x="30.5" y="11" width="3" height="4" fill="#14b8a6" />
    <rect x="46.5" y="15.5" width="5.5" height="3.2" rx="1.4" transform="rotate(42 46.5 15.5)" fill="#14b8a6" />
    <circle cx="32" cy="35" r="19" fill="#0b1324" stroke="url(#awLogoRing)" strokeWidth="3" />
    <circle cx="32" cy="35" r="13" stroke="#14b8a6" strokeOpacity="0.35" strokeWidth="1.3" strokeDasharray="3 2.5" />
    <circle cx="32" cy="35" r="7" stroke="#2dd4bf" strokeOpacity="0.4" strokeWidth="1.2" />
    <path d="M32 35 L32 18 A17 17 0 0 1 48 41 Z" fill="url(#awLogoSweep)" />
    <line x1="32" y1="19" x2="32" y2="22" stroke="#99f6e4" strokeWidth="2" strokeLinecap="round" />
    <line x1="48" y1="35" x2="45" y2="35" stroke="#99f6e4" strokeWidth="2" strokeLinecap="round" />
    <line x1="32" y1="51" x2="32" y2="48" stroke="#5eead4" strokeOpacity="0.7" strokeWidth="1.8" strokeLinecap="round" />
    <line x1="16" y1="35" x2="19" y2="35" stroke="#5eead4" strokeOpacity="0.7" strokeWidth="1.8" strokeLinecap="round" />
    <line x1="32" y1="35" x2="32" y2="23" stroke="#f8fafc" strokeWidth="2.6" strokeLinecap="round" />
    <line x1="32" y1="35" x2="42.5" y2="39.5" stroke="#34d399" strokeWidth="2.4" strokeLinecap="round" />
    <circle cx="40.5" cy="27.5" r="2.2" fill="#5eead4" />
    <circle cx="32" cy="35" r="3" fill="#0f172a" stroke="#5eead4" strokeWidth="2" />
  </svg>
);
