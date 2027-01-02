import React from 'react';

function Svg({ size = 18, className = '', style, children, viewBox = '0 0 24 24', ...rest }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox={viewBox}
      fill="none"
      aria-hidden="true"
      className={className}
      style={{ flexShrink: 0, ...style }}
      {...rest}
    >
      {children}
    </svg>
  );
}

export function SolidHexagonIcon(props) {
  return (
    <Svg {...props}>
      <path
        fill="currentColor"
        d="M10.9 2.3a2.2 2.2 0 0 1 2.2 0l6.6 3.8a2.2 2.2 0 0 1 1.1 1.9v7.6a2.2 2.2 0 0 1-1.1 1.9l-6.6 3.8a2.2 2.2 0 0 1-2.2 0l-6.6-3.8A2.2 2.2 0 0 1 3.2 15.6V8a2.2 2.2 0 0 1 1.1-1.9l6.6-3.8Z"
      />
    </Svg>
  );
}

export function SolidClockIcon(props) {
  return (
    <Svg {...props}>
      <path
        fill="currentColor"
        fillRule="evenodd"
        clipRule="evenodd"
        d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2Zm1 5a1 1 0 1 0-2 0v5.41c0 .27.11.52.29.71l3.3 3.3a1 1 0 0 0 1.42-1.42L13 12V7Z"
      />
    </Svg>
  );
}

export function SolidCpuIcon(props) {
  return (
    <Svg {...props}>
      <path
        fill="currentColor"
        d="M9 2a1 1 0 0 1 1 1v1h4V3a1 1 0 1 1 2 0v1h1.5A2.5 2.5 0 0 1 20 6.5V8h1a1 1 0 1 1 0 2h-1v4h1a1 1 0 1 1 0 2h-1v1.5a2.5 2.5 0 0 1-2.5 2.5H16v1a1 1 0 1 1-2 0v-1h-4v1a1 1 0 1 1-2 0v-1H6.5A2.5 2.5 0 0 1 4 17.5V16H3a1 1 0 1 1 0-2h1v-4H3a1 1 0 1 1 0-2h1V6.5A2.5 2.5 0 0 1 6.5 4H8V3a1 1 0 0 1 1-1Zm0 7v6h6V9H9Z"
      />
    </Svg>
  );
}

export function SolidRocketIcon(props) {
  return (
    <Svg {...props}>
      <path
        fill="currentColor"
        d="M14.12 2.45c3.05-.6 5.66-.1 6.95.25.25.07.46.28.53.53.35 1.29.85 3.9.25 6.95-.52 2.66-2 4.96-3.79 6.6l-.53.47-.49 2.75a1.5 1.5 0 0 1-2.4.93l-2.36-1.77c-.6.13-1.22.22-1.84.26l-3.8-3.8c.04-.62.13-1.24.26-1.84L5.13 11.4a1.5 1.5 0 0 1 .93-2.4l2.75-.49.47-.53c1.64-1.79 3.94-3.27 6.6-3.79h.24ZM15.5 7a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3ZM4.4 16.5c.86-.86 2.13-1 3.1-.3.7.97.56 2.24-.3 3.1-.95.95-3.2 1.4-4.2 1.5.1-1 .55-3.25 1.4-4.3Z"
      />
    </Svg>
  );
}

export function SolidShieldCheckIcon(props) {
  return (
    <Svg {...props}>
      <path
        fill="currentColor"
        fillRule="evenodd"
        clipRule="evenodd"
        d="M12 2.2c.27 0 .54.07.78.2l6.5 3.6c.45.25.72.73.72 1.25v4.65c0 4.86-3.16 8.93-7.68 10.17a1.25 1.25 0 0 1-.64 0C7.16 20.83 4 16.76 4 11.9V7.25c0-.52.27-1 .72-1.25l6.5-3.6c.24-.13.51-.2.78-.2Zm3.7 7.1a1 1 0 0 0-1.4-1.42L11 11.17l-1.3-1.3a1 1 0 1 0-1.4 1.42l2 2a1 1 0 0 0 1.4 0l4-4Z"
      />
    </Svg>
  );
}

export function SolidShieldIcon(props) {
  return (
    <Svg {...props}>
      <path
        fill="currentColor"
        d="M12 2.2c.27 0 .54.07.78.2l6.5 3.6c.45.25.72.73.72 1.25v4.65c0 4.86-3.16 8.93-7.68 10.17a1.25 1.25 0 0 1-.64 0C7.16 20.83 4 16.76 4 11.9V7.25c0-.52.27-1 .72-1.25l6.5-3.6c.24-.13.51-.2.78-.2Z"
      />
    </Svg>
  );
}

export function SolidGemIcon(props) {
  return (
    <Svg {...props}>
      <path
        fill="currentColor"
        d="M6.4 3.5h11.2a1 1 0 0 1 .84.45l3.2 4.9a1 1 0 0 1-.08 1.2l-8.8 10.1a1 1 0 0 1-1.52 0l-8.8-10.1a1 1 0 0 1-.08-1.2l3.2-4.9a1 1 0 0 1 .84-.45Z"
      />
    </Svg>
  );
}

export function SolidSparklesIcon(props) {
  return (
    <Svg {...props}>
      <path
        fill="currentColor"
        d="M10.5 2.4c.3-.8 1.4-.8 1.7 0l1.62 4.35a1 1 0 0 0 .59.59l4.35 1.62c.8.3.8 1.4 0 1.7l-4.35 1.62a1 1 0 0 0-.59.59L12.2 17.2c-.3.8-1.4.8-1.7 0l-1.62-4.35a1 1 0 0 0-.59-.59L3.94 10.66c-.8-.3-.8-1.4 0-1.7l4.35-1.62a1 1 0 0 0 .59-.59L10.5 2.4Zm8 12.2c.2-.52.94-.52 1.14 0l.56 1.5c.07.2.23.36.43.43l1.5.56c.52.2.52.94 0 1.14l-1.5.56a.7.7 0 0 0-.43.43l-.56 1.5c-.2.52-.94.52-1.14 0l-.56-1.5a.7.7 0 0 0-.43-.43l-1.5-.56c-.52-.2-.52-.94 0-1.14l1.5-.56a.7.7 0 0 0 .43-.43l.56-1.5Z"
      />
    </Svg>
  );
}

export function SolidUsersIcon(props) {
  return (
    <Svg {...props}>
      <path
        fill="currentColor"
        d="M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm7.5 1a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM9 13c-3.87 0-7 2.24-7 5v1.5a1.5 1.5 0 0 0 1.5 1.5h11a1.5 1.5 0 0 0 1.5-1.5V18c0-2.76-3.13-5-7-5Zm7.8.4c2.85.3 5.2 2.13 5.2 4.6v1.5a1.5 1.5 0 0 1-1.5 1.5h-2.8a3.2 3.2 0 0 0 .3-1.4V18c0-1.78-.75-3.42-1.97-4.64.25.02.51.03.77.04Z"
      />
    </Svg>
  );
}

export function SolidBotIcon(props) {
  return (
    <Svg {...props}>
      <path
        fill="currentColor"
        fillRule="evenodd"
        clipRule="evenodd"
        d="M12 2a1 1 0 0 1 1 1v2h3a4 4 0 0 1 4 4v7a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4V9a4 4 0 0 1 4-4h3V3a1 1 0 0 1 1-1Zm-3 9.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3Zm6 0a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3Zm-6 5a1 1 0 1 0 0 2h6a1 1 0 1 0 0-2H9Z"
      />
    </Svg>
  );
}

export function SolidGlobeIcon(props) {
  return (
    <Svg {...props}>
      <path
        fill="currentColor"
        fillRule="evenodd"
        clipRule="evenodd"
        d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm-6.85 7h3.28c.27-1.72.83-3.25 1.57-4.38A8.03 8.03 0 0 0 5.15 9Zm5.27-4.5c-.62.98-1.15 2.55-1.39 4.5h5.94c-.24-1.95-.77-3.52-1.39-4.5h-3.16ZM15.98 9h2.87a8.03 8.03 0 0 0-4.85-4.38c.74 1.13 1.3 2.66 1.57 4.38h.41Zm2.87 2H4.15a8.07 8.07 0 0 0 0 2h15.7a8.07 8.07 0 0 0 0-2Zm-.87 4h-2.41c-.27 1.72-.83 3.25-1.57 4.38A8.03 8.03 0 0 0 18.85 15h-.87Zm-4.96 0H9.03c.24 1.95.77 3.52 1.39 4.5h3.16c.62-.98 1.15-2.55 1.39-4.5h-1.95Zm-6 0H5.15A8.03 8.03 0 0 0 10 19.38c-.74-1.13-1.3-2.66-1.57-4.38H7.02Z"
      />
    </Svg>
  );
}

export function SolidDatabaseIcon(props) {
  return (
    <Svg {...props}>
      <path
        fill="currentColor"
        d="M12 2.5c-4.7 0-8.5 1.46-8.5 3.25S7.3 9 12 9s8.5-1.46 8.5-3.25S16.7 2.5 12 2.5Zm-8.5 6.2v3.55c0 1.79 3.8 3.25 8.5 3.25s8.5-1.46 8.5-3.25V8.7c-1.85 1.24-5 1.95-8.5 1.95S5.35 9.94 3.5 8.7Zm0 6.2v3.35c0 1.79 3.8 3.25 8.5 3.25s8.5-1.46 8.5-3.25V14.9c-1.85 1.24-5 1.95-8.5 1.95s-6.65-.71-8.5-1.95Z"
      />
    </Svg>
  );
}

export function SolidGamepadIcon(props) {
  return (
    <Svg {...props}>
      <path
        fill="currentColor"
        fillRule="evenodd"
        clipRule="evenodd"
        d="M6.8 6h10.4c2.65 0 4.8 2.15 4.8 4.8v2.6c0 2.65-2.15 4.8-4.8 4.8-1.45 0-2.75-.64-3.63-1.66a1.9 1.9 0 0 0-3.14 0A4.78 4.78 0 0 1 6.8 18.2C4.15 18.2 2 16.05 2 13.4v-2.6C2 8.15 4.15 6 6.8 6Zm.7 3a1 1 0 0 0-1 1v1H5.5a1 1 0 1 0 0 2h1v1a1 1 0 1 0 2 0v-1h1a1 1 0 1 0 0-2h-1v-1a1 1 0 0 0-1-1Zm10.5 1.5a1.25 1.25 0 1 1-2.5 0 1.25 1.25 0 0 1 2.5 0Zm-2.5 3a1.25 1.25 0 1 1 0 2.5 1.25 1.25 0 0 1 0-2.5Z"
      />
    </Svg>
  );
}

export function SolidActivityIcon(props) {
  return (
    <Svg {...props}>
      <path
        fill="currentColor"
        d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm1.02 4.3a1 1 0 0 1 1.75.4l1.53 5.3h2.2a1 1 0 1 1 0 2h-2.95a1 1 0 0 1-.96-.72l-.96-3.36-1.92 6.86a1 1 0 0 1-1.93-.02l-1.56-5.26H5.5a1 1 0 1 1 0-2h3.46a1 1 0 0 1 .96.71l.83 2.8 1.98-7.07c.08-.27.2-.48.29-.64Z"
      />
    </Svg>
  );
}

export function SolidZapIcon(props) {
  return (
    <Svg {...props}>
      <path
        fill="currentColor"
        d="M13.6 2.1a1 1 0 0 1 .88.99V9h4.6a1 1 0 0 1 .78 1.62l-8.4 10.6A1 1 0 0 1 9.68 20.6V14.8H5.1a1 1 0 0 1-.78-1.62l8.4-10.6c.22-.28.54-.45.88-.48Z"
      />
    </Svg>
  );
}

export function SolidBookOpenIcon(props) {
  return (
    <Svg {...props}>
      <path
        fill="currentColor"
        d="M3.5 4.5A2.5 2.5 0 0 1 6 2h4.2c1.1 0 2.08.6 2.6 1.5.52-.9 1.5-1.5 2.6-1.5H19.5A2.5 2.5 0 0 1 22 4.5v13a1.5 1.5 0 0 1-1.5 1.5h-4.7c-.87 0-1.7.46-2.15 1.2a1 1 0 0 1-1.7 0c-.45-.74-1.28-1.2-2.15-1.2H5A1.5 1.5 0 0 1 3.5 17.5v-13Z"
      />
    </Svg>
  );
}

export function SolidLayoutGridIcon(props) {
  return (
    <Svg {...props}>
      <rect x="3" y="3" width="8" height="8" rx="2.2" fill="currentColor" />
      <rect x="13" y="3" width="8" height="8" rx="2.2" fill="currentColor" />
      <rect x="3" y="13" width="8" height="8" rx="2.2" fill="currentColor" />
      <rect x="13" y="13" width="8" height="8" rx="2.2" fill="currentColor" />
    </Svg>
  );
}

export function SolidMessageSquareIcon(props) {
  return (
    <Svg {...props}>
      <path
        fill="currentColor"
        fillRule="evenodd"
        clipRule="evenodd"
        d="M5 3h14a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3H9.4l-4.7 3.76A1 1 0 0 1 3 21V6a3 3 0 0 1 2-3Zm2.5 6.25a1.25 1.25 0 1 0 0 2.5 1.25 1.25 0 0 0 0-2.5Zm4.5 0a1.25 1.25 0 1 0 0 2.5 1.25 1.25 0 0 0 0-2.5Zm4.5 0a1.25 1.25 0 1 0 0 2.5 1.25 1.25 0 0 0 0-2.5Z"
      />
    </Svg>
  );
}

export function SolidCoinsIcon(props) {
  return (
    <Svg {...props}>
      <path
        fill="currentColor"
        d="M12 3c-3.87 0-7 1.34-7 3s3.13 3 7 3 7-1.34 7-3-3.13-3-7-3Zm-7 5.5v3c0 1.66 3.13 3 7 3s7-1.34 7-3v-3c-1.58 1.07-4.14 1.65-7 1.65S6.58 9.57 5 8.5Zm0 5.5v3c0 1.66 3.13 3 7 3s7-1.34 7-3v-3c-1.58 1.07-4.14 1.65-7 1.65S6.58 15.07 5 14Z"
      />
    </Svg>
  );
}

export function SolidGiftIcon(props) {
  return (
    <Svg {...props}>
      <path
        fill="currentColor"
        d="M7.5 3A2.5 2.5 0 0 0 5.1 6.2c.25.67.9 1.15 1.65 1.3H4a2 2 0 0 0-2 2v2a1 1 0 0 0 1 1h8V8.5h2V12.5h8a1 1 0 0 0 1-1v-2a2 2 0 0 0-2-2h-2.75c.75-.15 1.4-.63 1.65-1.3A2.5 2.5 0 0 0 16.5 3c-1.66 0-3.12 1.27-4.5 2.95C10.62 4.27 9.16 3 7.5 3ZM4 14v5a2 2 0 0 0 2 2h5v-7H4Zm9 7h5a2 2 0 0 0 2-2v-5h-7v7Z"
      />
    </Svg>
  );
}

export function SolidTicketIcon(props) {
  return (
    <Svg {...props}>
      <path
        fill="currentColor"
        fillRule="evenodd"
        clipRule="evenodd"
        d="M4 5.5A2.5 2.5 0 0 0 1.5 8v2.1a.9.9 0 0 0 .9.9 1.1 1.1 0 1 1 0 2.2.9.9 0 0 0-.9.9V16a2.5 2.5 0 0 0 2.5 2.5h16a2.5 2.5 0 0 0 2.5-2.5v-1.9a.9.9 0 0 0-.9-.9 1.1 1.1 0 1 1 0-2.2.9.9 0 0 0 .9-.9V8A2.5 2.5 0 0 0 20 5.5H4Zm5 3a1 1 0 0 0-1 1v5a1 1 0 1 0 2 0v-5a1 1 0 0 0-1-1Zm6 0a1 1 0 0 0-1 1v5a1 1 0 1 0 2 0v-5a1 1 0 0 0-1-1Z"
      />
    </Svg>
  );
}

export function SolidAwardIcon(props) {
  return (
    <Svg {...props}>
      <path
        fill="currentColor"
        d="M12 2a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13Zm-4.5 13.7V21a.8.8 0 0 0 1.24.67L12 19.6l3.26 2.07A.8.8 0 0 0 16.5 21v-5.3a8.44 8.44 0 0 1-4.5 1.3 8.44 8.44 0 0 1-4.5-1.3Z"
      />
    </Svg>
  );
}

export function SolidCreditCardIcon(props) {
  return (
    <Svg {...props}>
      <path
        fill="currentColor"
        fillRule="evenodd"
        clipRule="evenodd"
        d="M4.5 4.5A2.5 2.5 0 0 0 2 7v10a2.5 2.5 0 0 0 2.5 2.5h15A2.5 2.5 0 0 0 22 17V7a2.5 2.5 0 0 0-2.5-2.5h-15ZM4 9.5h16V8H4v1.5ZM6 15a1 1 0 0 1 1-1h4a1 1 0 1 1 0 2H7a1 1 0 0 1-1-1Z"
      />
    </Svg>
  );
}

export function SolidSmartphoneIcon(props) {
  return (
    <Svg {...props}>
      <path
        fill="currentColor"
        fillRule="evenodd"
        clipRule="evenodd"
        d="M7.5 2A2.5 2.5 0 0 0 5 4.5v15A2.5 2.5 0 0 0 7.5 22h9a2.5 2.5 0 0 0 2.5-2.5v-15A2.5 2.5 0 0 0 16.5 2h-9ZM11 18a1 1 0 1 0 0 2h2a1 1 0 1 0 0-2h-2Z"
      />
    </Svg>
  );
}
