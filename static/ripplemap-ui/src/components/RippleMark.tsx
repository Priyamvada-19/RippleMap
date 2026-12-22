import React from 'react';

interface RippleMarkProps {
  size?: number;
  className?: string;
  animated?: boolean;
  variant?: 'dark' | 'light';
}

/**
 * Original RippleMap Observatory brand motif:
 * concentric ripple rings, a central engineering node, and expanding dependency dots.
 */
export const RippleMark: React.FC<RippleMarkProps> = ({
  size = 20,
  className,
  animated = false,
  variant = 'dark',
}) => {
  const isDark = variant === 'dark';
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 28 28"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <circle
        cx="14"
        cy="14"
        r="11.5"
        stroke={isDark ? '#72A894' : '#3D6E5C'}
        strokeOpacity={isDark ? 0.56 : 0.48}
        strokeWidth="1.2"
        strokeDasharray="3 2.5"
        className={animated ? 'rm-motif-ring-outer' : undefined}
      />
      <circle
        cx="14"
        cy="14"
        r="7.4"
        stroke={isDark ? '#76A8A0' : '#3A6A63'}
        strokeOpacity={isDark ? 0.88 : 0.82}
        strokeWidth="1.35"
      />
      <path
        d="M14 14 L21.2 9.4 M14 14 L19.8 20.4 M14 14 L7.6 18.8"
        stroke={isDark ? '#B8C9BE' : '#3D6E5C'}
        strokeOpacity="0.54"
        strokeWidth="1"
      />
      <circle cx="14" cy="14" r="3" fill={isDark ? '#F2F1E9' : '#293A32'} />
      <circle cx="21.4" cy="9.2" r="1.8" fill="#D6A968" />
      <circle cx="20" cy="20.6" r="1.6" fill="#76A8A0" />
      <circle cx="7.4" cy="19" r="1.6" fill="#C77968" />
    </svg>
  );
};
