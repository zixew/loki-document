import React from 'react';

export type ToolIconId =
  | 'pdf-to-docx'
  | 'pdf-to-xlsx'
  | 'pdf-to-png'
  | 'pdf-to-jpg'
  | 'pdf-to-webp'
  | 'images-to-pdf'
  | 'text-to-pdf'
  | 'editor'
  | 'merge'
  | 'split';

interface ToolIconProps {
  id: ToolIconId;
  className?: string;
}

export const ToolIcon: React.FC<ToolIconProps> = ({ id, className }) => {
  const shared = {
    viewBox: '0 0 32 32',
    fill: 'none',
    className: className ? `tool-icon-svg ${className}` : 'tool-icon-svg',
    'aria-hidden': true as const,
  };

  switch (id) {
    case 'pdf-to-docx':
      return (
        <svg {...shared}>
          <path
            d="M7 4h12l6 6v18a1.5 1.5 0 0 1-1.5 1.5H7A1.5 1.5 0 0 1 5.5 28V5.5A1.5 1.5 0 0 1 7 4Z"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinejoin="round"
          />
          <path d="M19 4v6h6" stroke="currentColor" strokeWidth="1.75" strokeLinejoin="round" />
          <path
            d="M9.5 13.5l1.6 6.5 1.9-4.5 1.9 4.5 1.6-6.5"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M19 14.5h3.5M19 18h3.5M9.5 23.5h13"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        </svg>
      );

    case 'pdf-to-xlsx':
      return (
        <svg {...shared}>
          <rect
            x="4.5"
            y="5.5"
            width="23"
            height="21"
            rx="2"
            stroke="currentColor"
            strokeWidth="1.75"
          />
          <path
            d="M4.5 11.5h23M4.5 16.5h23M4.5 21.5h23M12 11.5v15M19.5 11.5v15"
            stroke="currentColor"
            strokeWidth="1.5"
          />
          <rect x="6" y="7" width="6" height="3" rx="0.5" fill="currentColor" opacity="0.28" />
        </svg>
      );

    case 'pdf-to-png':
      return (
        <svg {...shared}>
          <rect
            x="4.5"
            y="6"
            width="23"
            height="20"
            rx="2.5"
            stroke="currentColor"
            strokeWidth="1.75"
          />
          <circle cx="11.5" cy="12" r="2.2" stroke="currentColor" strokeWidth="1.6" />
          <path
            d="M5.5 22.5l6-5.5 4.2 3.8 3.6-3.2 7.2 6.4"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'pdf-to-jpg':
      return (
        <svg {...shared}>
          <path
            d="M5.5 10.5a2 2 0 0 1 2-2h3.2l1.6-2.2h7.4l1.6 2.2h3.2a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2h-17a2 2 0 0 1-2-2v-13Z"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinejoin="round"
          />
          <circle cx="16" cy="17" r="4.5" stroke="currentColor" strokeWidth="1.75" />
          <path
            d="M16 12.5l2.2 3.8M19.9 14.8l-3.9 2.2M16 21.5l-2.2-3.8"
            stroke="currentColor"
            strokeWidth="1.35"
            strokeLinecap="round"
          />
          <circle cx="22.8" cy="12" r="1" fill="currentColor" />
        </svg>
      );

    case 'pdf-to-webp':
      return (
        <svg {...shared}>
          <rect
            x="8"
            y="5"
            width="19"
            height="14"
            rx="2"
            stroke="currentColor"
            strokeWidth="1.6"
            opacity="0.5"
          />
          <rect
            x="5"
            y="10"
            width="19"
            height="14"
            rx="2"
            fill="var(--bg-surface)"
            stroke="currentColor"
            strokeWidth="1.75"
          />
          <path
            d="M8.5 20l4-4 3 2.8 2.5-2.3 3.5 3.5"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M11 27.5h10M13.5 25l2.5 2.5 2.5-2.5"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'images-to-pdf':
      return (
        <svg {...shared}>
          <rect
            x="4.5"
            y="7.5"
            width="13"
            height="12"
            rx="1.8"
            stroke="currentColor"
            strokeWidth="1.65"
          />
          <circle cx="8.5" cy="11.5" r="1.2" fill="currentColor" />
          <path
            d="M6 17.5l3.2-3.2 2.4 2 2.2-2.1 2.2 2.4"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M15 11h7.5l4.5 4.5v11a1.5 1.5 0 0 1-1.5 1.5H15a1.5 1.5 0 0 1-1.5-1.5V12.5A1.5 1.5 0 0 1 15 11Z"
            fill="var(--bg-surface)"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinejoin="round"
          />
          <path d="M22.5 11v4.5H27" stroke="currentColor" strokeWidth="1.65" strokeLinejoin="round" />
          <path d="M17 20h6.5M17 23.5h4.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      );

    case 'text-to-pdf':
      return (
        <svg {...shared}>
          <path
            d="M6.5 4.5h13l6 6V26a1.5 1.5 0 0 1-1.5 1.5h-17.5A1.5 1.5 0 0 1 5 26V6A1.5 1.5 0 0 1 6.5 4.5Z"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinejoin="round"
          />
          <path d="M19.5 4.5v6h6" stroke="currentColor" strokeWidth="1.75" strokeLinejoin="round" />
          <path
            d="M9.5 12h6.5M9.5 16h12M9.5 19.5h12M9.5 23h8"
            stroke="currentColor"
            strokeWidth="1.65"
            strokeLinecap="round"
          />
        </svg>
      );

    case 'editor':
      return (
        <svg {...shared}>
          <path
            d="M6.5 5h12l4.5 4.5V14M6.5 5A1.5 1.5 0 0 0 5 6.5v19A1.5 1.5 0 0 0 6.5 27H16"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path d="M9 12h7.5M9 16h5.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          <path
            d="M24.8 14.2a2.1 2.1 0 0 1 3 3l-8.4 8.4-4.1 1.1 1.1-4.1 8.4-8.4Z"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'merge':
      return (
        <svg {...shared}>
          <rect
            x="4.5"
            y="5"
            width="10"
            height="12"
            rx="1.5"
            stroke="currentColor"
            strokeWidth="1.65"
          />
          <rect
            x="17.5"
            y="5"
            width="10"
            height="12"
            rx="1.5"
            stroke="currentColor"
            strokeWidth="1.65"
          />
          <path
            d="M9.5 17v3.5L16 23l6.5-2.5V17M16 23v4.5M13.5 25l2.5 2.5 2.5-2.5"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'split':
      return (
        <svg {...shared}>
          <rect
            x="4.5"
            y="6"
            width="9.5"
            height="19.5"
            rx="1.5"
            stroke="currentColor"
            strokeWidth="1.75"
          />
          <rect
            x="18"
            y="6"
            width="9.5"
            height="19.5"
            rx="1.5"
            stroke="currentColor"
            strokeWidth="1.75"
          />
          <path
            d="M16 4v3M16 10.5v3M16 17v3M16 23.5v4"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
          />
        </svg>
      );
  }
};
