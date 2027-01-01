import React, { useId } from 'react';

interface RelayLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showWordmark?: boolean;
  variant?: 'adaptive' | 'dark-surface';
  className?: string;
}

const SIZE_MAP = {
  sm: { box: 'h-7 w-7', text: 'text-base', gap: 'gap-2' },
  md: { box: 'h-8 w-8', text: 'text-lg', gap: 'gap-2.5' },
  lg: { box: 'h-11 w-11', text: 'text-xl', gap: 'gap-3' },
};

export const RelayLogo: React.FC<RelayLogoProps> = ({
  size = 'md',
  showWordmark = true,
  variant = 'adaptive',
  className = '',
}) => {
  const gradId = useId();
  const dims = SIZE_MAP[size];
  const wordmarkClass =
    variant === 'dark-surface'
      ? 'text-white'
      : 'text-slate-900 dark:text-white';

  return (
    <span className={`inline-flex shrink-0 items-center ${dims.gap} whitespace-nowrap ${className}`}>
      <svg
        viewBox="0 0 32 32"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={`${dims.box} shrink-0`}
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={gradId} x1="4" y1="2" x2="28" y2="30" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#3b82f6" />
            <stop offset="100%" stopColor="#1d4ed8" />
          </linearGradient>
        </defs>
        <rect width="32" height="32" rx="9" fill={`url(#${gradId})`} />
        {/* Interlocking two-way relay / video beam mark */}
        <path
          d="M9.25 12.25A2.25 2.25 0 0 1 11.5 10h6.25a2.25 2.25 0 0 1 2.25 2.25v7.5A2.25 2.25 0 0 1 17.75 22H11.5a2.25 2.25 0 0 1-2.25-2.25v-7.5Z"
          fill="#ffffff"
        />
        <path
          d="M21 13.85 24.45 11.6a1.1 1.1 0 0 1 1.7.92v6.96a1.1 1.1 0 0 1-1.7.92L21 18.15v-4.3Z"
          fill="#bfdbfe"
        />
        <path
          d="M13.25 13.65 17 16l-3.75 2.35v-4.7Z"
          fill="#1d4ed8"
        />
      </svg>

      {showWordmark && (
        <span className={`${dims.text} font-bold leading-none tracking-tight ${wordmarkClass}`}>
          Relay
        </span>
      )}
    </span>
  );
};
