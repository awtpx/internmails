export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <rect width="32" height="32" rx="8" fill="var(--color-10)" />
      <path
        d="M7 11.5A2.5 2.5 0 0 1 9.5 9h13a2.5 2.5 0 0 1 2.5 2.5v9a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 7 20.5v-9Z"
        fill="var(--color-3)"
      />
      <path d="m8 11 8 5.5L24 11" stroke="var(--color-10)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="23.5" cy="21.5" r="4.5" fill="var(--color-22)" stroke="var(--color-3)" strokeWidth="1.5" />
      <path d="m21.6 21.6 1.3 1.3 2.6-2.7" stroke="var(--color-3)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
