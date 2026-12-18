import React, { useState } from 'react';
import { useI18n } from '../i18n/I18nContext';
import { purgeAllSessions } from '../privacy/purge';

export interface PrivacyWorkspaceProps {
  onNavigate?: (path: string) => void;
  onBackToHome?: () => void;
}

const LOCAL_STORAGE_KEYS = [
  'lokidocument_theme',
  'lokidocument_locale',
  'lokidocument_recent_tickets',
] as const;

export const PrivacyWorkspace: React.FC<PrivacyWorkspaceProps> = ({
  onNavigate,
  onBackToHome,
}) => {
  const { t } = useI18n();
  const [memoryPurged, setMemoryPurged] = useState(false);
  const [settingsCleared, setSettingsCleared] = useState(false);

  const handleBackClick = (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey ||
      event.button !== 0
    ) {
      return;
    }
    if (onNavigate) {
      event.preventDefault();
      onNavigate('/');
      return;
    }
    if (onBackToHome) {
      event.preventDefault();
      onBackToHome();
    }
  };

  const handlePurgeNow = () => {
    purgeAllSessions();
    setMemoryPurged(true);
  };

  const handleClearLocalSettings = () => {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        for (const key of LOCAL_STORAGE_KEYS) {
          window.localStorage.removeItem(key);
        }
      }
    } catch {
      // Ignore storage access errors in restricted browsing modes
    }
    setSettingsCleared(true);
  };

  const storageRows = [
    {
      id: LOCAL_STORAGE_KEYS[0],
      label: t.privacy.page.storageThemeLabel,
      desc: t.privacy.page.storageThemeDesc,
    },
    {
      id: LOCAL_STORAGE_KEYS[1],
      label: t.privacy.page.storageLocaleLabel,
      desc: t.privacy.page.storageLocaleDesc,
    },
    {
      id: LOCAL_STORAGE_KEYS[2],
      label: t.privacy.page.storageTicketsLabel,
      desc: t.privacy.page.storageTicketsDesc,
    },
  ];

  return (
    <section
      id="panel-privacy"
      aria-label={t.privacy.page.sectionAria}
      className="workspace-panel"
    >
      <header className="tool-page-header">
        <div className="tool-page-header-main">
          <a
            href="/"
            className="icon-btn tool-page-back"
            onClick={handleBackClick}
          >
            &larr; {t.common.backToAllCategories}
          </a>
          <div style={{ marginTop: 'var(--space-2)' }}>
            <span className="ocr-badge">{t.privacy.page.kicker}</span>
            <h1
              className="workspace-title"
              style={{ marginTop: 'var(--space-2)' }}
            >
              {t.privacy.page.heading}
            </h1>
            <p className="workspace-desc">{t.privacy.page.subtitle}</p>
          </div>
        </div>
      </header>

      <div
        style={{
          display: 'grid',
          gap: 'var(--space-5)',
          marginTop: 'var(--space-5)',
        }}
      >
        <article
          className="surface-pane"
          style={{ padding: 'var(--space-6)' }}
        >
          <div className="support-card-head">
            <h2
              style={{
                fontSize: 'var(--text-lg)',
                fontWeight: 600,
                color: 'var(--ink-primary)',
                margin: 0,
              }}
            >
              {t.privacy.page.localTitle}
            </h2>
            <span className="ocr-badge">{t.privacy.page.localBadge}</span>
          </div>

          <p
            style={{
              color: 'var(--ink-secondary)',
              marginTop: 'var(--space-3)',
              lineHeight: 1.6,
            }}
          >
            {t.privacy.page.localDesc}
          </p>

          <ul
            style={{
              margin: 'var(--space-4) 0',
              paddingLeft: 'var(--space-5)',
              display: 'grid',
              gap: 'var(--space-2)',
              color: 'var(--ink-primary)',
              lineHeight: 1.55,
            }}
          >
            {t.privacy.page.localItems.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>

          <p className="control-help" style={{ marginBottom: 'var(--space-4)' }}>
            {t.privacy.page.localAutoPurgeNote}
          </p>

          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              gap: 'var(--space-3)',
            }}
          >
            <button
              type="button"
              className="btn-secondary"
              onClick={handlePurgeNow}
            >
              {t.privacy.deleteDataNow}
            </button>
            {memoryPurged && (
              <span
                role="status"
                style={{
                  fontSize: 'var(--text-sm)',
                  color: 'var(--status-sage)',
                  fontWeight: 500,
                }}
              >
                {t.privacy.dataClearedNotice}
              </span>
            )}
          </div>
        </article>

        <article
          className="surface-pane"
          style={{ padding: 'var(--space-6)' }}
        >
          <div className="support-card-head">
            <h2
              style={{
                fontSize: 'var(--text-lg)',
                fontWeight: 600,
                color: 'var(--ink-primary)',
                margin: 0,
              }}
            >
              {t.privacy.page.remoteTitle}
            </h2>
            <span
              style={{
                fontSize: 'var(--text-xs)',
                fontWeight: 600,
                padding: 'var(--space-1) var(--space-2)',
                borderRadius: 'var(--radius-sm)',
                backgroundColor: 'var(--bg-chip)',
                color: 'var(--ink-secondary)',
              }}
            >
              {t.privacy.page.remoteBadge}
            </span>
          </div>

          <p
            style={{
              color: 'var(--ink-secondary)',
              marginTop: 'var(--space-3)',
              lineHeight: 1.6,
            }}
          >
            {t.privacy.page.remoteDesc}
          </p>

          <div
            style={{
              display: 'grid',
              gap: 'var(--space-4)',
              marginTop: 'var(--space-4)',
            }}
          >
            <div
              style={{
                padding: 'var(--space-4)',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--border-hairline)',
                backgroundColor: 'var(--bg-elevated)',
              }}
            >
              <h3
                style={{
                  fontSize: 'var(--text-md)',
                  fontWeight: 600,
                  margin: 0,
                  color: 'var(--ink-primary)',
                }}
              >
                {t.privacy.page.remoteYoutubeTitle}
              </h3>
              <p
                style={{
                  color: 'var(--ink-secondary)',
                  marginTop: 'var(--space-2)',
                  marginBottom: 0,
                  lineHeight: 1.55,
                  fontSize: 'var(--text-base)',
                }}
              >
                {t.privacy.page.remoteYoutubeDesc}
              </p>
            </div>

            <div
              style={{
                padding: 'var(--space-4)',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--border-hairline)',
                backgroundColor: 'var(--bg-elevated)',
              }}
            >
              <h3
                style={{
                  fontSize: 'var(--text-md)',
                  fontWeight: 600,
                  margin: 0,
                  color: 'var(--ink-primary)',
                }}
              >
                {t.privacy.page.remoteSupportTitle}
              </h3>
              <p
                style={{
                  color: 'var(--ink-secondary)',
                  marginTop: 'var(--space-2)',
                  marginBottom: 0,
                  lineHeight: 1.55,
                  fontSize: 'var(--text-base)',
                }}
              >
                {t.privacy.page.remoteSupportDesc}
              </p>
            </div>
          </div>
        </article>

        <article
          className="surface-pane"
          style={{ padding: 'var(--space-6)' }}
        >
          <h2
            style={{
              fontSize: 'var(--text-lg)',
              fontWeight: 600,
              color: 'var(--ink-primary)',
              margin: 0,
            }}
          >
            {t.privacy.page.storageTitle}
          </h2>
          <p
            style={{
              color: 'var(--ink-secondary)',
              marginTop: 'var(--space-3)',
              lineHeight: 1.6,
            }}
          >
            {t.privacy.page.storageDesc}
          </p>

          <dl
            style={{
              display: 'grid',
              gap: 'var(--space-3)',
              margin: 'var(--space-4) 0',
            }}
          >
            {storageRows.map((row) => (
              <div
                key={row.id}
                style={{
                  padding: 'var(--space-3) var(--space-4)',
                  borderRadius: 'var(--radius-md)',
                  border: '1px solid var(--border-hairline)',
                  backgroundColor: 'var(--bg-elevated)',
                }}
              >
                <dt
                  style={{
                    fontSize: 'var(--text-sm)',
                    fontWeight: 600,
                    color: 'var(--ink-primary)',
                  }}
                >
                  {row.label}
                </dt>
                <dd
                  style={{
                    margin: 'var(--space-1) 0 0',
                    fontSize: 'var(--text-sm)',
                    color: 'var(--ink-secondary)',
                    lineHeight: 1.5,
                  }}
                >
                  {row.desc}
                </dd>
              </div>
            ))}
          </dl>

          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              gap: 'var(--space-3)',
            }}
          >
            <button
              type="button"
              className="btn-primary"
              onClick={handleClearLocalSettings}
            >
              {t.privacy.page.clearLocalSettings}
            </button>
            {settingsCleared && (
              <span
                role="status"
                style={{
                  fontSize: 'var(--text-sm)',
                  color: 'var(--status-sage)',
                  fontWeight: 500,
                }}
              >
                {t.privacy.page.clearedNotice}
              </span>
            )}
          </div>
        </article>

        <article
          className="surface-pane"
          style={{ padding: 'var(--space-6)' }}
        >
          <h2
            style={{
              fontSize: 'var(--text-lg)',
              fontWeight: 600,
              color: 'var(--ink-primary)',
              margin: 0,
            }}
          >
            {t.privacy.page.noThirdPartyTitle}
          </h2>
          <p
            style={{
              color: 'var(--ink-secondary)',
              marginTop: 'var(--space-3)',
              marginBottom: 0,
              lineHeight: 1.6,
            }}
          >
            {t.privacy.page.noThirdPartyDesc}
          </p>
        </article>
      </div>
    </section>
  );
};
