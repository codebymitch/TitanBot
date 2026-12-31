import React, { useId } from "react";

export function AstrayCover() {
  const uid = useId();
  const bgId = `astray-bg-${uid}`;
  const glowId = `astray-glow-${uid}`;
  const sphereId = `astray-sphere-${uid}`;

  return (
    <svg viewBox="0 0 320 420" className="fa-cover-svg" aria-hidden="true">
      <defs>
        <linearGradient id={bgId} x1="0" y1="0" x2="0.4" y2="1">
          <stop offset="0%" stopColor="#070B18" />
          <stop offset="55%" stopColor="#0C1938" />
          <stop offset="100%" stopColor="#060811" />
        </linearGradient>
        <radialGradient id={glowId} cx="50%" cy="54%" r="48%">
          <stop offset="0%" stopColor="#3B82F6" stopOpacity="0.42" />
          <stop offset="60%" stopColor="#1D4ED8" stopOpacity="0.1" />
          <stop offset="100%" stopColor="#060811" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={sphereId} cx="38%" cy="32%" r="65%">
          <stop offset="0%" stopColor="#F8FAFC" />
          <stop offset="28%" stopColor="#93C5FD" />
          <stop offset="68%" stopColor="#1E3A8A" />
          <stop offset="100%" stopColor="#091128" />
        </radialGradient>
      </defs>

      <rect width="320" height="420" fill={`url(#${bgId})`} />
      <rect width="320" height="420" fill={`url(#${glowId})`} />

      {/* Perspective WebGL floor grid */}
      <g stroke="#3B82F6" strokeOpacity="0.22" strokeWidth="1">
        <line x1="160" y1="150" x2="-30" y2="420" />
        <line x1="160" y1="150" x2="45" y2="420" />
        <line x1="160" y1="150" x2="110" y2="420" />
        <line x1="160" y1="150" x2="160" y2="420" />
        <line x1="160" y1="150" x2="210" y2="420" />
        <line x1="160" y1="150" x2="275" y2="420" />
        <line x1="160" y1="150" x2="350" y2="420" />
        <line x1="20" y1="220" x2="300" y2="220" />
        <line x1="10" y1="268" x2="310" y2="268" />
        <line x1="0" y1="326" x2="320" y2="326" />
        <line x1="0" y1="388" x2="320" y2="388" />
      </g>

      {/* Left & Right 3D labyrinth walls */}
      <polygon points="0,68 96,136 96,262 0,342" fill="#101A33" stroke="#3B82F6" strokeOpacity="0.35" strokeWidth="1.2" />
      <polygon points="320,68 224,136 224,262 320,342" fill="#0D152B" stroke="#3B82F6" strokeOpacity="0.3" strokeWidth="1.2" />
      <polygon points="96,136 224,136 224,220 96,220" fill="#090E1D" stroke="#60A5FA" strokeOpacity="0.24" strokeWidth="1" />

      {/* Inner maze blocks */}
      <g fill="#16254A" stroke="#60A5FA" strokeOpacity="0.45" strokeWidth="1">
        <polygon points="48,184 96,200 96,248 48,236" />
        <polygon points="272,184 224,200 224,248 272,236" />
      </g>

      {/* Sphere floor shadow */}
      <ellipse cx="160" cy="296" rx="46" ry="14" fill="#02040A" fillOpacity="0.78" />
      <ellipse cx="160" cy="294" rx="34" ry="8" fill="#3B82F6" fillOpacity="0.22" />

      {/* Steel 3D Sphere */}
      <circle cx="160" cy="242" r="48" fill={`url(#${sphereId})`} />
      <circle cx="160" cy="242" r="48" fill="none" stroke="#93C5FD" strokeOpacity="0.5" strokeWidth="1.2" />
      <ellipse cx="143" cy="222" rx="14" ry="8" transform="rotate(-24 143 222)" fill="#FFFFFF" fillOpacity="0.55" />
    </svg>
  );
}

export function HextrisCover() {
  const uid = useId();
  const bgId = `hex-bg-${uid}`;
  const glowId = `hex-glow-${uid}`;

  return (
    <svg viewBox="0 0 320 420" className="fa-cover-svg" aria-hidden="true">
      <defs>
        <linearGradient id={bgId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#090A12" />
          <stop offset="55%" stopColor="#121426" />
          <stop offset="100%" stopColor="#08090E" />
        </linearGradient>
        <radialGradient id={glowId} cx="50%" cy="48%" r="48%">
          <stop offset="0%" stopColor="#F5C418" stopOpacity="0.26" />
          <stop offset="55%" stopColor="#3B82F6" stopOpacity="0.14" />
          <stop offset="100%" stopColor="#08090E" stopOpacity="0" />
        </radialGradient>
      </defs>

      <rect width="320" height="420" fill={`url(#${bgId})`} />
      <rect width="320" height="420" fill={`url(#${glowId})`} />

      {/* Subtle radial lanes */}
      <g stroke="#FFFFFF" strokeOpacity="0.06" strokeWidth="1">
        <line x1="160" y1="205" x2="160" y2="10" />
        <line x1="160" y1="205" x2="315" y2="115" />
        <line x1="160" y1="205" x2="315" y2="295" />
        <line x1="160" y1="205" x2="160" y2="400" />
        <line x1="160" y1="205" x2="5" y2="295" />
        <line x1="160" y1="205" x2="5" y2="115" />
      </g>

      {/* Outer falling arcade bars */}
      <g transform="translate(160, 205)">
        <polygon points="-38,-126 38,-126 31,-112 -31,-112" fill="#3B82F6" opacity="0.92" />
        <polygon points="-32,-106 32,-106 25,-92 -25,-92" fill="#F5C418" opacity="0.95" />

        <polygon points="88,-68 122,-8 109,-2 76,-59" fill="#34D399" opacity="0.92" />
        <polygon points="71,-53 101,-2 88,5 59,-45" fill="#F43F5E" opacity="0.9" />

        <polygon points="34,116 -34,116 -27,102 27,102" fill="#F43F5E" opacity="0.9" />
        <polygon points="-102,48 -68,-12 -55,-5 -89,55" fill="#3B82F6" opacity="0.88" />
        <polygon points="-85,-68 -50,-118 -40,-107 -73,-59" fill="#34D399" opacity="0.85" />

        {/* Stacked hex ring */}
        <polygon
          points="0,-82 71,-41 71,41 0,82 -71,41 -71,-41"
          fill="none"
          stroke="#F5C418"
          strokeWidth="6"
          strokeLinejoin="round"
          opacity="0.85"
        />
        <polygon
          points="0,-66 57,-33 57,33 0,66 -57,33 -57,-33"
          fill="none"
          stroke="#3B82F6"
          strokeWidth="5"
          strokeLinejoin="round"
          opacity="0.9"
        />
        {/* Core hexagon */}
        <polygon
          points="0,-48 42,-24 42,24 0,48 -42,24 -42,-24"
          fill="#151926"
          stroke="#FFFFFF"
          strokeOpacity="0.4"
          strokeWidth="2"
        />
        <polygon
          points="0,-24 21,-12 21,12 0,24 -21,12 -21,-12"
          fill="#F5C418"
          fillOpacity="0.18"
          stroke="#F5C418"
          strokeOpacity="0.7"
          strokeWidth="1.5"
        />
      </g>
    </svg>
  );
}

export function ChessCover() {
  const uid = useId();
  const bgId = `chess-bg-${uid}`;
  const rimId = `chess-rim-${uid}`;
  const kingId = `king-grad-${uid}`;
  const knightId = `knight-grad-${uid}`;

  return (
    <svg viewBox="0 0 320 420" className="fa-cover-svg" aria-hidden="true">
      <defs>
        <linearGradient id={bgId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#0A0C12" />
          <stop offset="60%" stopColor="#121622" />
          <stop offset="100%" stopColor="#07080C" />
        </linearGradient>
        <radialGradient id={rimId} cx="50%" cy="44%" r="48%">
          <stop offset="0%" stopColor="#3B82F6" stopOpacity="0.28" />
          <stop offset="50%" stopColor="#F5C418" stopOpacity="0.12" />
          <stop offset="100%" stopColor="#07080C" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={kingId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#F8FAFC" />
          <stop offset="60%" stopColor="#CBD5E1" />
          <stop offset="100%" stopColor="#64748B" />
        </linearGradient>
        <linearGradient id={knightId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#FDE68A" />
          <stop offset="50%" stopColor="#F5C418" />
          <stop offset="100%" stopColor="#92400E" />
        </linearGradient>
      </defs>

      <rect width="320" height="420" fill={`url(#${bgId})`} />
      <rect width="320" height="420" fill={`url(#${rimId})`} />

      {/* Perspective checkerboard */}
      <g opacity="0.85">
        <polygon points="30,278 290,278 320,378 0,378" fill="#0F131E" stroke="#FFFFFF" strokeOpacity="0.1" />
        <polygon points="75,278 130,278 120,322 54,322" fill="#1E2538" />
        <polygon points="185,278 240,278 258,322 195,322" fill="#1E2538" />
        <polygon points="120,322 195,322 204,378 112,378" fill="#2563EB" fillOpacity="0.38" stroke="#60A5FA" strokeOpacity="0.6" />
        <polygon points="18,322 54,322 40,378 0,378" fill="#1E2538" />
        <polygon points="258,322 302,322 320,378 268,378" fill="#1E2538" />
      </g>

      {/* King Silhouette */}
      <g transform="translate(120, 96)">
        <rect x="27" y="0" width="8" height="24" rx="2" fill={`url(#${kingId})`} />
        <rect x="19" y="7" width="24" height="7" rx="2" fill={`url(#${kingId})`} />
        <path
          d="M15,32 C15,24 47,24 47,32 L43,54 L50,62 L12,62 L19,54 Z"
          fill={`url(#${kingId})`}
        />
        <path
          d="M18,64 L44,64 L52,158 L10,158 Z"
          fill={`url(#${kingId})`}
        />
        <rect x="2" y="158" width="58" height="14" rx="5" fill={`url(#${kingId})`} />
        <rect x="-4" y="174" width="70" height="14" rx="6" fill="#94A3B8" />
      </g>

      {/* Gold Knight Silhouette */}
      <g transform="translate(178, 134)">
        <path
          d="M44,18 L52,4 L60,16 C78,24 88,46 84,72 C76,74 68,70 62,64 C56,76 62,96 72,118 L18,118 C18,86 24,58 34,42 L14,48 L10,36 L34,20 Z"
          fill={`url(#${knightId})`}
          stroke="#FEF3C7"
          strokeOpacity="0.4"
          strokeWidth="1.2"
        />
        <rect x="10" y="120" width="68" height="13" rx="5" fill={`url(#${knightId})`} />
        <rect x="4" y="135" width="80" height="13" rx="6" fill="#B45309" />
      </g>
    </svg>
  );
}

export function Cover2048() {
  const uid = useId();
  const bgId = `g2048-bg-${uid}`;
  const glowId = `g2048-glow-${uid}`;
  const heroId = `g2048-hero-${uid}`;

  return (
    <svg viewBox="0 0 320 420" className="fa-cover-svg" aria-hidden="true">
      <defs>
        <linearGradient id={bgId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#0C0A08" />
          <stop offset="60%" stopColor="#17120B" />
          <stop offset="100%" stopColor="#08080A" />
        </linearGradient>
        <radialGradient id={glowId} cx="50%" cy="48%" r="50%">
          <stop offset="0%" stopColor="#F5C418" stopOpacity="0.34" />
          <stop offset="65%" stopColor="#D97706" stopOpacity="0.08" />
          <stop offset="100%" stopColor="#08080A" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={heroId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#FDE047" />
          <stop offset="50%" stopColor="#F5C418" />
          <stop offset="100%" stopColor="#CA8A04" />
        </linearGradient>
      </defs>

      <rect width="320" height="420" fill={`url(#${bgId})`} />
      <rect width="320" height="420" fill={`url(#${glowId})`} />

      {/* Board frame */}
      <rect x="44" y="88" width="232" height="232" rx="18" fill="#181512" stroke="#FFFFFF" strokeOpacity="0.1" strokeWidth="1.5" />

      {/* Secondary tiles */}
      <g fontFamily="'Plus Jakarta Sans', Inter, sans-serif" fontWeight="800" textAnchor="middle">
        <rect x="58" y="102" width="64" height="64" rx="10" fill="#26221E" stroke="#FFFFFF" strokeOpacity="0.08" />
        <text x="90" y="142" fill="#9CA3AF" fontSize="22">2</text>

        <rect x="128" y="102" width="64" height="64" rx="10" fill="#2E261C" stroke="#F5C418" strokeOpacity="0.2" />
        <text x="160" y="142" fill="#FDE68A" fontSize="22">16</text>

        <rect x="198" y="102" width="64" height="64" rx="10" fill="#3B2D18" stroke="#F5C418" strokeOpacity="0.28" />
        <text x="230" y="142" fill="#FBBF24" fontSize="22">64</text>

        <rect x="58" y="172" width="64" height="64" rx="10" fill="#212532" stroke="#3B82F6" strokeOpacity="0.3" />
        <text x="90" y="212" fill="#93C5FD" fontSize="21">128</text>

        <rect x="198" y="242" width="64" height="64" rx="10" fill="#29231C" stroke="#FFFFFF" strokeOpacity="0.1" />
        <text x="230" y="282" fill="#D1D5DB" fontSize="20">512</text>

        <rect x="58" y="242" width="64" height="64" rx="10" fill="#1F1C18" />
        <rect x="128" y="242" width="64" height="64" rx="10" fill="#1F1C18" />
        <rect x="198" y="172" width="64" height="64" rx="10" fill="#1F1C18" />

        {/* Radiant 2048 Hero Tile */}
        <rect x="120" y="164" width="84" height="84" rx="13" fill={`url(#${heroId})`} stroke="#FEF9C3" strokeOpacity="0.65" strokeWidth="1.5" />
        <text x="162" y="215" fill="#090A0D" fontSize="26" letterSpacing="-0.5">2048</text>
      </g>
    </svg>
  );
}

export const COVER_BY_ID = {
  astray: AstrayCover,
  hextris: HextrisCover,
  chess: ChessCover,
  "2048": Cover2048,
};
