import React from 'react';
import { useI18n } from '../i18n/I18nContext';

export interface GeneralLoaderStep {
  id: string;
  num: string;
  label: string;
  state: 'done' | 'active' | 'pending';
}

export interface GeneralLoaderProps {
  variant?: 'inline' | 'panel' | 'focused';
  title: string;
  subtitle?: string;
  percent?: number;
  steps?: GeneralLoaderStep[];
  onCancel?: () => void;
  motionPaused?: boolean;
}

export const GeneralLoader: React.FC<GeneralLoaderProps> = ({
  variant = 'panel',
  title,
  subtitle,
  percent,
  steps,
  onCancel,
  motionPaused = false,
}) => {
  const { t } = useI18n();
  const isDeterminate = typeof percent === 'number' && Number.isFinite(percent);
  const clampedPercent = isDeterminate
    ? Math.max(0, Math.min(100, Math.round(percent)))
    : 0;

  return (
    <div
      className={`general-loader general-loader--${variant}`}
      data-paused={motionPaused ? 'true' : 'false'}
      role="status"
      aria-live="polite"
    >
      <div className="general-loader-head">
        <div className="general-loader-visual" aria-hidden="true">
          <div className="gl-stage">
            <div className="gl-sheet gl-sheet--back" />
            <div className="gl-sheet gl-sheet--front">
              <span className="gl-bar" />
              <span className="gl-bar gl-bar--2" />
              <span className="gl-bar gl-bar--3" />
            </div>
            <svg className="gl-ring-svg" viewBox="0 0 64 64" fill="none">
              <circle
                cx="32"
                cy="32"
                r="27"
                stroke="var(--border-hairline)"
                strokeWidth="2"
              />
              <g className="gl-ring">
                <circle
                  cx="32"
                  cy="32"
                  r="27"
                  stroke="var(--accent-vermilion)"
                  strokeWidth="2.5"
                  strokeDasharray="42 128"
                  strokeLinecap="round"
                />
                <line
                  x1="32"
                  y1="2"
                  x2="32"
                  y2="9"
                  stroke="var(--accent-vermilion)"
                  strokeWidth="2"
                />
              </g>
            </svg>
          </div>
        </div>

        <div className="general-loader-copy">
          <div className="general-loader-title-row">
            <h3 className="general-loader-title">{title}</h3>
            {isDeterminate && (
              <span className="general-loader-percent">{clampedPercent}%</span>
            )}
          </div>
          {subtitle && <p className="general-loader-subtitle">{subtitle}</p>}
        </div>
      </div>

      {isDeterminate ? (
        <div
          className="general-loader-track"
          role="progressbar"
          aria-valuenow={clampedPercent}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div
            className="general-loader-fill"
            style={{ transform: `scaleX(${clampedPercent / 100})` }}
          />
        </div>
      ) : (
        <div className="general-loader-track" aria-hidden="true">
          <div className="general-loader-fill general-loader-fill--indeterminate" />
        </div>
      )}

      {steps && steps.length > 0 && (
        <ol className="step-list general-loader-steps">
          {steps.map((step) => (
            <li
              key={step.id}
              className="step-item"
              data-step-state={step.state}
            >
              <span className="step-num">{step.num}</span>
              <span className="step-name">{step.label}</span>
            </li>
          ))}
        </ol>
      )}

      {onCancel && (
        <div className="general-loader-actions">
          <button
            type="button"
            className="btn-secondary"
            onClick={onCancel}
          >
            {t.common.cancel}
          </button>
        </div>
      )}
    </div>
  );
};
