import React from 'react';
import { useI18n } from '../i18n/I18nContext';
import type { PrivacyNoticeVariant } from '../i18n/types';

export interface PrivacyNoticeProps {
  variant: PrivacyNoticeVariant;
  onNavigate?: (path: string) => void;
  className?: string;
}

export const PrivacyNotice: React.FC<PrivacyNoticeProps> = ({
  variant,
  onNavigate,
  className,
}) => {
  const { t } = useI18n();
  const isLocal = variant === 'local' || variant === 'done';

  const handleLinkClick = (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (
      !onNavigate ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey ||
      event.button !== 0
    ) {
      return;
    }
    event.preventDefault();
    onNavigate('/privasi');
  };

  return (
    <aside
      role="note"
      className={className ? `privacy-notice ${className}` : 'privacy-notice'}
      style={{
        display: 'flex',
        alignItems: 'flex-start',
        gap: 'var(--space-3)',
        padding: 'var(--space-3) var(--space-4)',
        borderRadius: 'var(--radius-md)',
        border: '1px solid var(--border-hairline)',
        backgroundColor: isLocal ? 'var(--accent-soft-bg)' : 'var(--bg-elevated)',
        color: 'var(--ink-primary)',
        fontSize: 'var(--text-sm)',
        lineHeight: 1.5,
      }}
    >
      <svg
        width="18"
        height="18"
        viewBox="0 0 20 20"
        fill="none"
        aria-hidden="true"
        style={{
          flexShrink: 0,
          marginTop: '2px',
          color: isLocal ? 'var(--accent-text)' : 'var(--ink-secondary)',
        }}
      >
        {isLocal ? (
          <>
            <path
              d="M10 2.5L4 5v4.5c0 4 2.6 6.8 6 8 3.4-1.2 6-4 6-8V5l-6-2.5Z"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinejoin="round"
            />
            <path
              d="M7.5 10.2 9.3 12l3.4-3.6"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </>
        ) : (
          <>
            <circle
              cx="10"
              cy="10"
              r="7.25"
              stroke="currentColor"
              strokeWidth="1.6"
            />
            <path
              d="M10 9v4.2M10 6.4v.2"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
            />
          </>
        )}
      </svg>
      <div style={{ flex: 1, minWidth: 0 }}>
        <span>{t.privacy.notices[variant]}</span>{' '}
        <a
          href="/privasi"
          onClick={handleLinkClick}
          style={{
            color: 'var(--accent-text)',
            fontWeight: 600,
            textDecoration: 'underline',
            textUnderlineOffset: '2px',
            whiteSpace: 'nowrap',
          }}
        >
          {t.privacy.learnMore}
        </a>
      </div>
    </aside>
  );
};
