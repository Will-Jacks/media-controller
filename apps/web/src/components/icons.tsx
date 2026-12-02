import type { SVGProps } from 'react';

type IconProps = SVGProps<SVGSVGElement>;

const Svg = ({ children, ...props }: IconProps) => (
  <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" {...props}>
    {children}
  </svg>
);

export const PlayIcon = (p: IconProps) => (
  <Svg {...p}>
    <path
      fill="currentColor"
      d="M8 5.14v13.72a1 1 0 0 0 1.52.85l10.79-6.86a1 1 0 0 0 0-1.7L9.52 4.29A1 1 0 0 0 8 5.14Z"
    />
  </Svg>
);

export const PauseIcon = (p: IconProps) => (
  <Svg {...p}>
    <rect fill="currentColor" x="6" y="4.5" width="4" height="15" rx="1.2" />
    <rect fill="currentColor" x="14" y="4.5" width="4" height="15" rx="1.2" />
  </Svg>
);

export const NextIcon = (p: IconProps) => (
  <Svg {...p}>
    <path
      fill="currentColor"
      d="M5 6.2v11.6a1 1 0 0 0 1.55.83l8.4-5.8a1 1 0 0 0 0-1.66l-8.4-5.8A1 1 0 0 0 5 6.2Z"
    />
    <rect fill="currentColor" x="16.5" y="5" width="2.8" height="14" rx="1" />
  </Svg>
);

export const PreviousIcon = (p: IconProps) => (
  <Svg {...p}>
    <path
      fill="currentColor"
      d="M19 6.2v11.6a1 1 0 0 1-1.55.83l-8.4-5.8a1 1 0 0 1 0-1.66l8.4-5.8A1 1 0 0 1 19 6.2Z"
    />
    <rect fill="currentColor" x="4.7" y="5" width="2.8" height="14" rx="1" />
  </Svg>
);

export const HeartIcon = ({ filled, ...p }: IconProps & { filled?: boolean }) => (
  <Svg {...p}>
    <path
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth="2"
      strokeLinejoin="round"
      d="M12 20.3s-7.5-4.6-9.3-9.2C1.4 7.8 3.6 4.5 7 4.5c2 0 3.5 1.1 5 3 1.5-1.9 3-3 5-3 3.4 0 5.6 3.3 4.3 6.6-1.8 4.6-9.3 9.2-9.3 9.2Z"
    />
  </Svg>
);

export const VolumeLowIcon = (p: IconProps) => (
  <Svg {...p}>
    <path
      fill="currentColor"
      d="M4 9.5h3.5L12 5.5v13l-4.5-4H4a1 1 0 0 1-1-1v-3a1 1 0 0 1 1-1Z"
    />
  </Svg>
);

export const VolumeHighIcon = (p: IconProps) => (
  <Svg {...p}>
    <path
      fill="currentColor"
      d="M4 9.5h3.5L12 5.5v13l-4.5-4H4a1 1 0 0 1-1-1v-3a1 1 0 0 1 1-1Z"
    />
    <path
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"
    />
  </Svg>
);

export const MusicIcon = (p: IconProps) => (
  <Svg {...p}>
    <path
      fill="currentColor"
      d="M19 3.5v11.8a3.2 3.2 0 1 1-2-2.95V7.6l-8 1.8v7.9a3.2 3.2 0 1 1-2-2.95V6.6a1 1 0 0 1 .78-.98l10-2.2A1 1 0 0 1 19 3.5Z"
    />
  </Svg>
);
