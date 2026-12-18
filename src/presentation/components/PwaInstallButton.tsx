import React, { useEffect, useState } from 'react';
import { useI18n } from '../i18n/I18nContext';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

function isStandaloneMode(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return (
    Boolean(nav.standalone) ||
    (typeof window.matchMedia === 'function' &&
      window.matchMedia('(display-mode: standalone)').matches)
  );
}

function isIosSafariBrowser(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  const ua = window.navigator.userAgent || '';
  const isIos =
    /iPad|iPhone|iPod/i.test(ua) ||
    (window.navigator.platform === 'MacIntel' && window.navigator.maxTouchPoints > 1);
  return isIos && !isStandaloneMode();
}

export const PwaInstallButton: React.FC = () => {
  const { t } = useI18n();
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState<boolean>(isStandaloneMode);
  const [isIos, setIsIos] = useState<boolean>(isIosSafariBrowser);
  const [showIosGuide, setShowIosGuide] = useState<boolean>(false);

  useEffect(() => {
    setIsInstalled(isStandaloneMode());
    setIsIos(isIosSafariBrowser());

    const handleBeforeInstall = (event: Event) => {
      event.preventDefault();
      setDeferredPrompt(event as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
      setShowIosGuide(false);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    window.addEventListener('appinstalled', handleAppInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  if (isInstalled || (!deferredPrompt && !isIos)) {
    return null;
  }

  const handleInstallClick = async () => {
    if (deferredPrompt) {
      await deferredPrompt.prompt();
      try {
        const choice = await deferredPrompt.userChoice;
        if (choice.outcome === 'accepted') {
          setIsInstalled(true);
        }
      } finally {
        setDeferredPrompt(null);
      }
      return;
    }

    if (isIos) {
      setShowIosGuide(true);
    }
  };

  return (
    <>
      <button
        type="button"
        className="icon-btn pwa-install-btn"
        onClick={() => void handleInstallClick()}
        aria-label={t.topbar.installAppAria}
      >
        <svg viewBox="0 0 18 18" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
          <path d="M9 3v8.5M5.5 8.5L9 12l3.5-3.5M3.5 14.5h11" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <span>{t.topbar.installApp}</span>
      </button>

      {showIosGuide && (
        <div
          className="pwa-ios-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-ios-title"
          onClick={() => setShowIosGuide(false)}
        >
          <div className="pwa-ios-sheet" onClick={(e) => e.stopPropagation()}>
            <h2 id="pwa-ios-title" className="pwa-ios-title">
              {t.topbar.iosInstallTitle}
            </h2>
            <p className="control-help">{t.topbar.iosInstallSubtitle}</p>
            <ol className="pwa-ios-steps">
              <li>{t.topbar.iosInstallStep1}</li>
              <li>{t.topbar.iosInstallStep2}</li>
              <li>{t.topbar.iosInstallStep3}</li>
            </ol>
            <button
              type="button"
              className="btn-primary btn-block"
              onClick={() => setShowIosGuide(false)}
            >
              {t.common.close}
            </button>
          </div>
        </div>
      )}
    </>
  );
};
