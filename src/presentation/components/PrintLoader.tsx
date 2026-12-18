import React from 'react';

interface PrintLoaderProps {
  title: string;
  description: string;
}

export const PrintLoader: React.FC<PrintLoaderProps> = ({ title, description }) => {
  return (
    <div className="state-panel" role="status" aria-live="polite">
      <div className="loader-stage">
        <svg
          className="loader-glyph"
          viewBox="0 0 56 56"
          fill="none"
          aria-hidden="true"
        >
          <circle
            cx="28"
            cy="28"
            r="22"
            stroke="var(--border-hairline)"
            strokeWidth="2"
          />
          <g className="loader-ring">
            <circle
              cx="28"
              cy="28"
              r="22"
              stroke="var(--accent-vermilion)"
              strokeWidth="2.5"
              strokeDasharray="34 104"
              strokeLinecap="round"
            />
            <line
              x1="28"
              y1="2"
              x2="28"
              y2="9"
              stroke="var(--accent-vermilion)"
              strokeWidth="2"
            />
          </g>
          <rect
            className="loader-bar"
            x="17"
            y="21"
            width="22"
            height="3"
            rx="1.5"
            fill="var(--ink-primary)"
          />
          <rect
            className="loader-bar loader-bar--2"
            x="17"
            y="27"
            width="18"
            height="3"
            rx="1.5"
            fill="var(--ink-secondary)"
          />
          <rect
            className="loader-bar loader-bar--3"
            x="17"
            y="33"
            width="14"
            height="3"
            rx="1.5"
            fill="var(--accent-vermilion)"
          />
        </svg>
        <div>
          <h3 className="state-title">{title}</h3>
          <p className="control-help">{description}</p>
        </div>
      </div>
    </div>
  );
};
