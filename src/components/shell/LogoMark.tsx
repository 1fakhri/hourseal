/** The GoldenHour shield mark (same drawing as app/icon.svg). Decorative: the wordmark carries the name. */
export function LogoMark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" focusable="false" className="shrink-0">
      <rect width="32" height="32" rx="8" fill="#F5B53D" />
      <path
        d="M16 6.5 24 9.6v5.9c0 5-3.4 8.7-8 10.3-4.6-1.6-8-5.3-8-10.3V9.6L16 6.5Z"
        fill="none"
        stroke="#1C1917"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path d="m12.6 16.1 2.4 2.4 4.6-4.7" fill="none" stroke="#1C1917" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
