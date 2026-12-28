import React, { useId } from 'react';

type CoinSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

const PX_MAP: Record<CoinSize, number> = {
  xs: 15,
  sm: 19,
  md: 28,
  lg: 42,
  xl: 52,
};

/**
 * Minted metallic-gold Kajufa Coin SVG emblem featuring an embossed "K" monogram,
 * beveled outer rim, recessed inner ring, and subtle specular sheen.
 */
export const KajufaCoinIcon: React.FC<{ size?: CoinSize; className?: string }> = ({
  size = 'sm',
  className = '',
}) => {
  const uid = useId().replace(/:/g, '');
  const px = PX_MAP[size];
  const rimGrad = `kjf-rim-${uid}`;
  const faceGrad = `kjf-face-${uid}`;
  const innerGrad = `kjf-inner-${uid}`;
  const sheenGrad = `kjf-sheen-${uid}`;

  return (
    <svg
      width={px}
      height={px}
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={`inline-block shrink-0 select-none drop-shadow-[0_1px_2px_rgba(120,66,0,0.45)] ${className}`}
    >
      <defs>
        <linearGradient id={rimGrad} x1="8" y1="6" x2="56" y2="58" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFF1A8" />
          <stop offset="32%" stopColor="#E6A922" />
          <stop offset="70%" stopColor="#A96508" />
          <stop offset="100%" stopColor="#F5C443" />
        </linearGradient>

        <radialGradient id={faceGrad} cx="35%" cy="28%" r="72%">
          <stop offset="0%" stopColor="#FFF7C8" />
          <stop offset="38%" stopColor="#F6C445" />
          <stop offset="78%" stopColor="#CF8611" />
          <stop offset="100%" stopColor="#9A5907" />
        </radialGradient>

        <linearGradient id={innerGrad} x1="16" y1="14" x2="48" y2="50" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#8C4F06" stopOpacity="0.85" />
          <stop offset="50%" stopColor="#FFF0A6" stopOpacity="0.8" />
          <stop offset="100%" stopColor="#7A4204" stopOpacity="0.9" />
        </linearGradient>

        <linearGradient id={sheenGrad} x1="12" y1="8" x2="42" y2="38" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.58" />
          <stop offset="55%" stopColor="#FFFFFF" stopOpacity="0.08" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>
      </defs>

      {/* Outer beveled rim */}
      <circle cx="32" cy="32" r="30" fill={`url(#${rimGrad})`} />
      <circle cx="32" cy="32" r="29.2" stroke="#7A4304" strokeOpacity="0.45" strokeWidth="1.2" />

      {/* Main coin face */}
      <circle cx="32" cy="32" r="25.5" fill={`url(#${faceGrad})`} />

      {/* Subtle recessed inner bullion ring */}
      <circle cx="32" cy="32" r="21.5" stroke={`url(#${innerGrad})`} strokeWidth="1.4" />
      {px >= 28 && (
        <circle
          cx="32"
          cy="32"
          r="24.2"
          stroke="#FFF6C2"
          strokeOpacity="0.45"
          strokeWidth="0.9"
          strokeDasharray="1.8 2.4"
        />
      )}

      {/* Top-left specular polish arc */}
      <path
        d="M14 25C16.5 15 25 9.5 34.5 9.5C41 9.5 46.5 12 50 16.2C44.5 14 38 14.2 31.5 16.5C24.5 19 18.8 23.5 14 25Z"
        fill={`url(#${sheenGrad})`}
      />

      {/* Embossed engraved shadow layer for K */}
      <g transform="translate(0, 1.3)" opacity="0.5">
        <path
          d="M23.5 19.5H29.6V30.1L39.6 19.5H46.8L35.4 31.3L47.3 45H39.8L31.4 34.9L29.6 36.8V45H23.5V19.5Z"
          fill="#6B3A03"
        />
      </g>

      {/* Crisp center embossed K monogram */}
      <path
        d="M23.5 19.5H29.6V30.1L39.6 19.5H46.8L35.4 31.3L47.3 45H39.8L31.4 34.9L29.6 36.8V45H23.5V19.5Z"
        fill="#3B2103"
        stroke="#FFF3B5"
        strokeOpacity="0.55"
        strokeWidth="0.9"
        strokeLinejoin="round"
      />
    </svg>
  );
};
