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
  | 'split'
  | 'youtube-mp3'
  | 'youtube-mp4'
  | 'word-merge'
  | 'word-to-text'
  | 'word-to-html'
  | 'text-to-word'
  | 'excel-to-csv'
  | 'csv-to-excel'
  | 'excel-to-pdf'
  | 'excel-merge'
  | 'compress-pdf'
  | 'compress-image'
  | 'compress-word'
  | 'compress-excel'
  | 'video-compress'
  | 'video-convert'
  | 'video-trim'
  | 'video-to-audio'
  | 'video-to-gif'
  | 'video-mute'
  | 'video-transform'
  | 'video-merge'
  | 'audio-compress'
  | 'image-convert'
  | 'image-to-text'
  | 'pdf-to-text'
  | 'word-to-image'
  | 'excel-to-word'
  | 'audio-convert'
  | 'video-to-frames'
  | 'cat-pdf'
  | 'cat-word'
  | 'cat-excel'
  | 'cat-gambar'
  | 'cat-video'
  | 'cat-youtube';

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

    case 'youtube-mp3':
      return (
        <svg {...shared}>
          <path
            d="M5.5 16v3M9.5 12v11M13.5 8.5v15M17.5 13v9"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
          />
          <circle
            cx="23.5"
            cy="21"
            r="5.5"
            fill="var(--bg-surface)"
            stroke="currentColor"
            strokeWidth="1.75"
          />
          <path
            d="M22.2 18.7l3.8 2.3-3.8 2.3v-4.6Z"
            fill="currentColor"
          />
        </svg>
      );

    case 'youtube-mp4':
      return (
        <svg {...shared}>
          <rect
            x="4.5"
            y="6.5"
            width="23"
            height="19"
            rx="3"
            stroke="currentColor"
            strokeWidth="1.75"
          />
          <path
            d="M9 6.5v3M23 6.5v3M9 22.5v3M23 22.5v3"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
          <path
            d="M13.8 12.2l6.8 3.8-6.8 3.8v-7.6Z"
            fill="currentColor"
          />
        </svg>
      );

    case 'word-merge':
      return (
        <svg {...shared}>
          <rect
            x="4"
            y="4.5"
            width="10.5"
            height="12.5"
            rx="1.5"
            stroke="currentColor"
            strokeWidth="1.65"
          />
          <path
            d="M6.6 8.5l1.1 4.2 1.5-2.8 1.5 2.8 1.1-4.2"
            stroke="currentColor"
            strokeWidth="1.45"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <rect
            x="17.5"
            y="4.5"
            width="10.5"
            height="12.5"
            rx="1.5"
            stroke="currentColor"
            strokeWidth="1.65"
          />
          <path
            d="M20.1 8.5l1.1 4.2 1.5-2.8 1.5 2.8 1.1-4.2"
            stroke="currentColor"
            strokeWidth="1.45"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M9.25 17v3.2L16 23l6.75-2.8V17M16 23v4.5M13.5 25l2.5 2.5 2.5-2.5"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'word-to-text':
      return (
        <svg {...shared}>
          <rect
            x="4"
            y="5.5"
            width="12"
            height="15.5"
            rx="1.8"
            stroke="currentColor"
            strokeWidth="1.7"
          />
          <path
            d="M6.8 10.5l1.3 5 1.9-3.6 1.9 3.6 1.3-5"
            stroke="currentColor"
            strokeWidth="1.55"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M16 13.5h4.5M18.8 11.2l2.2 2.3-2.2 2.3"
            stroke="currentColor"
            strokeWidth="1.65"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <rect
            x="18.5"
            y="11"
            width="9.5"
            height="15.5"
            rx="1.8"
            fill="var(--bg-surface)"
            stroke="currentColor"
            strokeWidth="1.7"
          />
          <path
            d="M21 15.5h4.5M21 19h4.5M21 22.5h3"
            stroke="currentColor"
            strokeWidth="1.55"
            strokeLinecap="round"
          />
        </svg>
      );

    case 'word-to-html':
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
            d="M12 15.5L8.8 19l3.2 3.5M20 15.5l3.2 3.5-3.2 3.5M17.2 14.8l-2.4 8.4"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'text-to-word':
      return (
        <svg {...shared}>
          <rect
            x="4"
            y="6"
            width="11.5"
            height="14.5"
            rx="1.8"
            stroke="currentColor"
            strokeWidth="1.65"
          />
          <path
            d="M7 10.5h5.5M7 14h5.5M7 17.5h3.5"
            stroke="currentColor"
            strokeWidth="1.55"
            strokeLinecap="round"
          />
          <path
            d="M14.5 10.5h7.5l5 5v10a1.5 1.5 0 0 1-1.5 1.5h-11a1.5 1.5 0 0 1-1.5-1.5V12a1.5 1.5 0 0 1 1.5-1.5Z"
            fill="var(--bg-surface)"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinejoin="round"
          />
          <path d="M22 10.5v5h5" stroke="currentColor" strokeWidth="1.65" strokeLinejoin="round" />
          <path
            d="M16.2 18l1.3 5 1.9-3.4 1.9 3.4 1.3-5"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'excel-to-csv':
      return (
        <svg {...shared}>
          <rect
            x="4.5"
            y="5"
            width="14.5"
            height="14"
            rx="1.8"
            stroke="currentColor"
            strokeWidth="1.7"
          />
          <path
            d="M4.5 10h14.5M4.5 14.5h14.5M11.5 5v14"
            stroke="currentColor"
            strokeWidth="1.45"
          />
          <rect
            x="16.5"
            y="14"
            width="11"
            height="13"
            rx="2"
            fill="var(--bg-surface)"
            stroke="currentColor"
            strokeWidth="1.75"
          />
          <path
            d="M19.5 18.5h5M19.5 22h2.5"
            stroke="currentColor"
            strokeWidth="1.55"
            strokeLinecap="round"
          />
          <path
            d="M24.2 21.5c0 1.4-.6 2.4-1.4 3"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
          />
        </svg>
      );

    case 'csv-to-excel':
      return (
        <svg {...shared}>
          <rect
            x="4"
            y="5.5"
            width="11.5"
            height="13.5"
            rx="1.8"
            stroke="currentColor"
            strokeWidth="1.65"
          />
          <path
            d="M6.8 10h5.8M6.8 13.5h3.5"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
          <path
            d="M12.2 13c0 1.3-.5 2.2-1.2 2.8"
            stroke="currentColor"
            strokeWidth="1.65"
            strokeLinecap="round"
          />
          <rect
            x="13.5"
            y="12.5"
            width="14.5"
            height="14"
            rx="1.8"
            fill="var(--bg-surface)"
            stroke="currentColor"
            strokeWidth="1.75"
          />
          <path
            d="M13.5 17.5h14.5M13.5 22h14.5M20.5 12.5v14"
            stroke="currentColor"
            strokeWidth="1.5"
          />
          <rect x="15" y="14" width="4" height="2" rx="0.4" fill="currentColor" opacity="0.3" />
        </svg>
      );

    case 'excel-to-pdf':
      return (
        <svg {...shared}>
          <rect
            x="4"
            y="5.5"
            width="14"
            height="13.5"
            rx="1.8"
            stroke="currentColor"
            strokeWidth="1.7"
          />
          <path
            d="M4 10.5h14M4 15h14M10.5 5.5v13.5"
            stroke="currentColor"
            strokeWidth="1.45"
          />
          <path
            d="M15.5 11.5h7l4.5 4.5v10a1.5 1.5 0 0 1-1.5 1.5h-10A1.5 1.5 0 0 1 14 26V13a1.5 1.5 0 0 1 1.5-1.5Z"
            fill="var(--bg-surface)"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinejoin="round"
          />
          <path d="M22.5 11.5V16H27" stroke="currentColor" strokeWidth="1.65" strokeLinejoin="round" />
          <rect x="16.5" y="19" width="8" height="4.5" rx="0.8" fill="currentColor" opacity="0.22" />
          <path d="M18 21.2h5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      );

    case 'excel-merge':
      return (
        <svg {...shared}>
          <rect
            x="4"
            y="4.5"
            width="10.5"
            height="12"
            rx="1.5"
            stroke="currentColor"
            strokeWidth="1.65"
          />
          <path d="M4 9h10.5M9.2 4.5v12" stroke="currentColor" strokeWidth="1.35" />
          <rect
            x="17.5"
            y="4.5"
            width="10.5"
            height="12"
            rx="1.5"
            stroke="currentColor"
            strokeWidth="1.65"
          />
          <path d="M17.5 9h10.5M22.7 4.5v12" stroke="currentColor" strokeWidth="1.35" />
          <path
            d="M9.25 16.5v3.5L16 23l6.75-3v-3.5M16 23v4.5M13.5 25l2.5 2.5 2.5-2.5"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'compress-pdf':
      return (
        <svg {...shared}>
          <path
            d="M8.5 5.5h10l5 5v15a1.5 1.5 0 0 1-1.5 1.5H8.5A1.5 1.5 0 0 1 7 25.5v-18.5A1.5 1.5 0 0 1 8.5 5.5Z"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinejoin="round"
          />
          <path d="M18.5 5.5v5h5" stroke="currentColor" strokeWidth="1.65" strokeLinejoin="round" />
          <path
            d="M15.25 11.5v4.5M12.8 14l2.45 2.45L17.7 14"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M15.25 24.5V20M12.8 22l2.45-2.45L17.7 22"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M10.5 18h9.5"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeDasharray="2 2"
          />
        </svg>
      );

    case 'compress-image':
      return (
        <svg {...shared}>
          <rect
            x="5"
            y="6"
            width="22"
            height="20"
            rx="2.5"
            stroke="currentColor"
            strokeWidth="1.75"
          />
          <circle cx="11.5" cy="12" r="1.9" stroke="currentColor" strokeWidth="1.55" />
          <path
            d="M6.5 22.5l4.8-4.4 3.2 2.9 3.4-3.1 6.1 5.1"
            stroke="currentColor"
            strokeWidth="1.55"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M2.5 16h4.5M5 13.8L7.2 16 5 18.2M29.5 16H25M27 13.8L24.8 16 27 18.2"
            stroke="currentColor"
            strokeWidth="1.65"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'cat-pdf':
      return (
        <svg {...shared}>
          <path
            d="M7 4.5h11.5L24.5 10.5V26a1.5 1.5 0 0 1-1.5 1.5H7A1.5 1.5 0 0 1 5.5 26V6A1.5 1.5 0 0 1 7 4.5Z"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinejoin="round"
          />
          <path d="M18.5 4.5v6h6" stroke="currentColor" strokeWidth="1.75" strokeLinejoin="round" />
          <rect x="8.5" y="15" width="13" height="6.5" rx="1.2" fill="currentColor" opacity="0.2" />
          <path
            d="M10.5 18.2h9"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
          />
        </svg>
      );

    case 'cat-word':
      return (
        <svg {...shared}>
          <rect
            x="5.5"
            y="4.5"
            width="21"
            height="23"
            rx="2"
            stroke="currentColor"
            strokeWidth="1.75"
          />
          <path
            d="M10 10.5l1.9 7 2.1-4.8 2.1 4.8 1.9-7"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M10 21.5h12"
            stroke="currentColor"
            strokeWidth="1.65"
            strokeLinecap="round"
          />
        </svg>
      );

    case 'cat-excel':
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
            d="M4.5 12h23M4.5 18.5h23M12.5 5.5v21M20 12v14.5"
            stroke="currentColor"
            strokeWidth="1.6"
          />
          <rect x="6" y="7" width="5" height="3.5" rx="0.5" fill="currentColor" opacity="0.3" />
        </svg>
      );

    case 'cat-gambar':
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
          <circle cx="11.2" cy="12" r="2.2" stroke="currentColor" strokeWidth="1.65" />
          <path
            d="M6 22.5l5.8-5.4 3.8 3.5 3.6-3.4 6.8 6.1"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'compress-word':
      return (
        <svg {...shared}>
          <path
            d="M8.5 5.5h10l5 5v15a1.5 1.5 0 0 1-1.5 1.5H8.5A1.5 1.5 0 0 1 7 25.5v-18.5A1.5 1.5 0 0 1 8.5 5.5Z"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinejoin="round"
          />
          <path d="M18.5 5.5v5h5" stroke="currentColor" strokeWidth="1.65" strokeLinejoin="round" />
          <path
            d="M11 13.5l1.3 5 1.7-3.4 1.7 3.4 1.3-5"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M2.5 16h3.5M4.5 14l2 2-2 2M29.5 16H26M27.5 14l-2 2 2 2"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'compress-excel':
      return (
        <svg {...shared}>
          <rect
            x="6.5"
            y="6"
            width="19"
            height="20"
            rx="2"
            stroke="currentColor"
            strokeWidth="1.75"
          />
          <path
            d="M6.5 12h19M6.5 18h19M14.5 6v20"
            stroke="currentColor"
            strokeWidth="1.5"
          />
          <rect x="8" y="7.5" width="5" height="3" rx="0.4" fill="currentColor" opacity="0.28" />
          <path
            d="M2.5 16h3.2M4.2 14l1.8 2-1.8 2M29.5 16h-3.2M27.8 14l-1.8 2 1.8 2"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'video-compress':
      return (
        <svg {...shared}>
          <rect
            x="6.5"
            y="7.5"
            width="19"
            height="17"
            rx="2.5"
            stroke="currentColor"
            strokeWidth="1.75"
          />
          <path d="M14 12.8l5.5 3.2-5.5 3.2v-6.4Z" fill="currentColor" />
          <path
            d="M2.5 16h3.2M4.2 14l1.8 2-1.8 2M29.5 16h-3.2M27.8 14l-1.8 2 1.8 2"
            stroke="currentColor"
            strokeWidth="1.65"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'video-convert':
      return (
        <svg {...shared}>
          <rect
            x="4.5"
            y="6.5"
            width="15"
            height="12"
            rx="2"
            stroke="currentColor"
            strokeWidth="1.65"
          />
          <path d="M10.5 10l4 2.5-4 2.5v-5Z" fill="currentColor" />
          <rect
            x="12.5"
            y="14.5"
            width="15"
            height="12"
            rx="2"
            fill="var(--bg-surface)"
            stroke="currentColor"
            strokeWidth="1.75"
          />
          <path
            d="M22.5 7.5a5 5 0 0 1 4 4M26.5 9.5v2h-2M9.5 25a5 5 0 0 1-4-4M5.5 23v-2h2"
            stroke="currentColor"
            strokeWidth="1.55"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path d="M18.5 18l4 2.5-4 2.5v-5Z" fill="currentColor" />
        </svg>
      );

    case 'video-trim':
      return (
        <svg {...shared}>
          <rect
            x="4.5"
            y="8"
            width="23"
            height="16"
            rx="2.2"
            stroke="currentColor"
            strokeWidth="1.75"
          />
          <path
            d="M10 8v16M22 8v16"
            stroke="currentColor"
            strokeWidth="1.75"
          />
          <rect x="10" y="8" width="12" height="16" fill="currentColor" opacity="0.16" />
          <path
            d="M7.2 13v6M24.8 13v6M16 4.5v3.5M16 24v3.5"
            stroke="currentColor"
            strokeWidth="1.65"
            strokeLinecap="round"
          />
        </svg>
      );

    case 'video-to-audio':
      return (
        <svg {...shared}>
          <rect
            x="4.5"
            y="6.5"
            width="14.5"
            height="13.5"
            rx="2"
            stroke="currentColor"
            strokeWidth="1.7"
          />
          <path d="M10.2 10.6l4.4 2.7-4.4 2.7v-5.4Z" fill="currentColor" />
          <path
            d="M20.5 23.5a2.5 2.5 0 1 1-2.5-2.5c.9 0 1.7.45 2.5 1V13l7-1.8v9.3a2.5 2.5 0 1 1-2.5-2.5c.9 0 1.7.45 2.5 1"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'video-to-gif':
      return (
        <svg {...shared}>
          <rect
            x="4.5"
            y="6.5"
            width="23"
            height="19"
            rx="2.8"
            stroke="currentColor"
            strokeWidth="1.75"
          />
          <path
            d="M11.5 13h-2a1.8 1.8 0 0 0-1.8 1.8v2.4A1.8 1.8 0 0 0 9.5 19h2v-2.6h-1.6M15.8 13v6M19.5 19v-6h3.8M19.5 16h2.8"
            stroke="currentColor"
            strokeWidth="1.65"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'video-mute':
      return (
        <svg {...shared}>
          <path
            d="M5.5 13h4.5l5.5-4.5v15L10 19H5.5a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1Z"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinejoin="round"
          />
          <path
            d="M20 12.5l6.5 7M26.5 12.5l-6.5 7"
            stroke="currentColor"
            strokeWidth="1.85"
            strokeLinecap="round"
          />
        </svg>
      );

    case 'video-transform':
      return (
        <svg {...shared}>
          <rect
            x="8"
            y="9.5"
            width="16"
            height="13"
            rx="2"
            stroke="currentColor"
            strokeWidth="1.75"
          />
          <path
            d="M16 9.5v13"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeDasharray="2 2"
          />
          <path
            d="M11.5 5.5a9.5 9.5 0 0 1 11.8 2.2M23.5 4.8v3.2h-3.2M20.5 26.5a9.5 9.5 0 0 1-11.8-2.2M8.5 27.2V24h3.2"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'video-merge':
      return (
        <svg {...shared}>
          <rect
            x="4"
            y="5"
            width="10.5"
            height="11.5"
            rx="1.8"
            stroke="currentColor"
            strokeWidth="1.65"
          />
          <path d="M8.2 8.7l3 2.1-3 2.1V8.7Z" fill="currentColor" />
          <rect
            x="17.5"
            y="5"
            width="10.5"
            height="11.5"
            rx="1.8"
            stroke="currentColor"
            strokeWidth="1.65"
          />
          <path d="M21.7 8.7l3 2.1-3 2.1V8.7Z" fill="currentColor" />
          <path
            d="M9.25 16.5v3.5L16 23l6.75-3v-3.5M16 23v4.5M13.5 25l2.5 2.5 2.5-2.5"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'audio-compress':
      return (
        <svg {...shared}>
          <path
            d="M9 14v4M12.5 10.5v11M16 7.5v17M19.5 10.5v11M23 14v4"
            stroke="currentColor"
            strokeWidth="1.85"
            strokeLinecap="round"
          />
          <path
            d="M2.5 16h3.5M4.4 13.8L6.5 16l-2.1 2.2M29.5 16H26M27.6 13.8L25.5 16l2.1 2.2"
            stroke="currentColor"
            strokeWidth="1.65"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'image-convert':
      return (
        <svg {...shared}>
          <rect
            x="4"
            y="5.5"
            width="14"
            height="12"
            rx="2"
            stroke="currentColor"
            strokeWidth="1.65"
          />
          <circle cx="8" cy="9.5" r="1.2" fill="currentColor" />
          <path
            d="M5.5 15.5l3.2-3 2.3 2 2.4-2.2 3.1 3.2"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <rect
            x="14"
            y="14.5"
            width="14"
            height="12"
            rx="2"
            fill="var(--bg-surface)"
            stroke="currentColor"
            strokeWidth="1.75"
          />
          <path
            d="M22.5 7a5 5 0 0 1 4 4M26.5 9v2h-2M9.5 25a5 5 0 0 1-4-4M5.5 23v-2h2"
            stroke="currentColor"
            strokeWidth="1.55"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M16 24l3.2-3 2.2 2 2.4-2.2 2.7 3.2"
            stroke="currentColor"
            strokeWidth="1.45"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'image-to-text':
      return (
        <svg {...shared}>
          <path
            d="M5 10V6.5A1.5 1.5 0 0 1 6.5 5H10M22 5h3.5A1.5 1.5 0 0 1 27 6.5V10M27 22v3.5a1.5 1.5 0 0 1-1.5 1.5H22M10 27H6.5A1.5 1.5 0 0 1 5 25.5V22"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
          />
          <path
            d="M10.5 12h11M16 12v9M12.5 21h7"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'pdf-to-text':
      return (
        <svg {...shared}>
          <path
            d="M5.5 4.5h11l4.5 4.5v13a1.5 1.5 0 0 1-1.5 1.5h-14A1.5 1.5 0 0 1 4 22V6a1.5 1.5 0 0 1 1.5-1.5Z"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinejoin="round"
          />
          <path d="M16.5 4.5V9H21" stroke="currentColor" strokeWidth="1.65" strokeLinejoin="round" />
          <path d="M8 13h8M8 16.5h6" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" />
          <rect
            x="16"
            y="14"
            width="12"
            height="13.5"
            rx="1.8"
            fill="var(--bg-surface)"
            stroke="currentColor"
            strokeWidth="1.75"
          />
          <path
            d="M19 18.5h6M19 21.5h6M19 24.5h4"
            stroke="currentColor"
            strokeWidth="1.55"
            strokeLinecap="round"
          />
        </svg>
      );

    case 'word-to-image':
      return (
        <svg {...shared}>
          <rect
            x="4"
            y="5"
            width="13"
            height="16.5"
            rx="1.8"
            stroke="currentColor"
            strokeWidth="1.7"
          />
          <path
            d="M7 10.2l1.4 5 1.8-3.6 1.8 3.6 1.4-5"
            stroke="currentColor"
            strokeWidth="1.55"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <rect
            x="13.5"
            y="13.5"
            width="14.5"
            height="13"
            rx="2"
            fill="var(--bg-surface)"
            stroke="currentColor"
            strokeWidth="1.75"
          />
          <circle cx="17.8" cy="17.8" r="1.3" fill="currentColor" />
          <path
            d="M15.2 24.5l3.6-3.4 2.6 2.3 2.4-2.2 2.8 3.3"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'excel-to-word':
      return (
        <svg {...shared}>
          <rect
            x="4"
            y="5.5"
            width="14"
            height="13.5"
            rx="1.8"
            stroke="currentColor"
            strokeWidth="1.7"
          />
          <path
            d="M4 10.5h14M4 15h14M10.5 5.5v13.5"
            stroke="currentColor"
            strokeWidth="1.45"
          />
          <path
            d="M15.5 11.5h7l4.5 4.5v10a1.5 1.5 0 0 1-1.5 1.5h-10A1.5 1.5 0 0 1 14 26V13a1.5 1.5 0 0 1 1.5-1.5Z"
            fill="var(--bg-surface)"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinejoin="round"
          />
          <path d="M22.5 11.5V16H27" stroke="currentColor" strokeWidth="1.65" strokeLinejoin="round" />
          <path
            d="M16.6 19l1.3 4.8 1.8-3.4 1.8 3.4 1.3-4.8"
            stroke="currentColor"
            strokeWidth="1.55"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'audio-convert':
      return (
        <svg {...shared}>
          <path
            d="M6.5 13v6M10 10v12M13.5 12v8"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
          <path
            d="M18.5 13.5l3 2.5-3 2.5M16 16h5.2"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M23.5 22a2.2 2.2 0 1 1-2.2-2.2c.8 0 1.5.4 2.2.9V11l4.5-1.2v8.5"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'video-to-frames':
      return (
        <svg {...shared}>
          <rect
            x="4"
            y="6"
            width="15"
            height="12.5"
            rx="2"
            stroke="currentColor"
            strokeWidth="1.7"
          />
          <path d="M9.8 9.6l4.4 2.6-4.4 2.6V9.6Z" fill="currentColor" />
          <rect
            x="13.5"
            y="14"
            width="14.5"
            height="12.5"
            rx="2"
            fill="var(--bg-surface)"
            stroke="currentColor"
            strokeWidth="1.75"
          />
          <circle cx="17.8" cy="18" r="1.2" fill="currentColor" />
          <path
            d="M15.2 24.5l3.4-3.2 2.4 2.2 2.5-2.3 3 3.3"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case 'cat-video':
      return (
        <svg {...shared}>
          <rect
            x="4"
            y="6.5"
            width="24"
            height="19"
            rx="3"
            stroke="currentColor"
            strokeWidth="1.75"
          />
          <path
            d="M4 11h24M9.5 6.5L12 11M16 6.5L18.5 11M22.5 6.5L25 11"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
          <path d="M13.8 14.5l6.2 3.6-6.2 3.6v-7.2Z" fill="currentColor" />
        </svg>
      );

    case 'cat-youtube':
      return (
        <svg {...shared}>
          <rect
            x="3.5"
            y="7.5"
            width="25"
            height="17"
            rx="4.5"
            stroke="currentColor"
            strokeWidth="1.8"
          />
          <path
            d="M13.5 12.2l6.8 3.8-6.8 3.8v-7.6Z"
            fill="currentColor"
          />
        </svg>
      );
  }
};
