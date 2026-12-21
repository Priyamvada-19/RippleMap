import React from 'react';

interface RippleMarkProps {
  size?: number;
  className?: string;
  animated?: boolean;
}

/**
 * Original RippleMap Observatory brand motif:
 * concentric ripple rings, a central engineering node, and expanding dependency dots.
 */
export const RippleMark: React.FC<RippleMarkProps> = ({
  size = 20,
  className,
  animated = false,
}) => (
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
      stroke="#57C5A0"
      strokeOpacity="0.42"
      strokeWidth="1.2"
      strokeDasharray="3 2.5"
      className={animated ? 'rm-motif-ring-outer' : undefined}
    />
    <circle
      cx="14"
      cy="14"
      r="7.4"
      stroke="#65CFCB"
      strokeOpacity="0.72"
      strokeWidth="1.35"
    />
    <path
      d="M14 14 L21.2 9.4 M14 14 L19.8 20.4 M14 14 L7.6 18.8"
      stroke="#57C5A0"
      strokeOpacity="0.48"
      strokeWidth="1"
    />
    <circle cx="14" cy="14" r="3" fill="#F1F0E9" />
    <circle cx="21.4" cy="9.2" r="1.75" fill="#E7AC68" />
    <circle cx="20" cy="20.6" r="1.55" fill="#65CFCB" />
    <circle cx="7.4" cy="19" r="1.5" fill="#E77D69" />
  </svg>
);
