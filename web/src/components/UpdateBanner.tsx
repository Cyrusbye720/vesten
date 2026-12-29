import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Icon } from './GimpArt';
import { usePwa } from '../context/PwaContext';
import { api } from '../lib/api';
import { compareVersions } from '../lib/format';
import { bestDownloadUrl } from '../lib/updater';
import type { UpdateInfo } from '../types';

function changelogLines(notes: string | null | undefined): string[] {
  if (!notes) return [];
  return notes
    .split('\n')
    .map((line) =>
      line
        .trim()
        .replace(/^#{1,6}\s*/, '')
        .replace(/^[-*]\s*/, '')
        .replace(/\*\*/g, '')
        .replace(/`([^`]+)`/g, '$1'),
    )
    .filter((line) => line.length > 3)
    .slice(0, 8);
}

export function UpdateBanner() {
  const { updateReady, applyUpdate, online, installAvailable, promptInstall } = usePwa();
  const [dismissedUpdate, setDismissedUpdate] = useState(false);
  const [dismissedRelease, setDismissedRelease] = useState<string | null>(null);
  const [dismissedInstall, setDismissedInstall] = useState(false);
  const [showChangelog, setShowChangelog] = useState(false);

  const updateQuery = useQuery({
    queryKey: ['update-info'],
    queryFn: () => api<UpdateInfo>('/updates/latest'),
    staleTime: 5 * 60_000,
    refetchInterval: 6 * 60 * 60_000,
    retry: false,
  });

  const latest = updateQuery.data;
  const newerVersion =
    latest?.version && compareVersions(latest.version, __APP_VERSION__) > 0 ? latest.version : null;

  useEffect(() => {
    if (updateReady) setDismissedUpdate(false);
  }, [updateReady]);

  useEffect(() => {
    if (!newerVersion || typeof window === 'undefined' || !('Notification' in window)) return;
    if (Notification.permission !== 'granted') return;
    const key = 'vesten.lastNotifiedUpdate';
    try {
      if (window.localStorage.getItem(key) === newerVersion) return;
      window.localStorage.setItem(key, newerVersion);
      new Notification('Vesten update available', {
        body: `Vesten v${newerVersion} is ready to download.`,
        tag: `vesten-update-${newerVersion}`,
      });
    } catch {
      void 0;
    }
  }, [newerVersion]);

  useEffect(() => {
    try {
      const seen = window.localStorage.getItem('vesten.lastSeenAppVersion');
      if (seen && seen !== __APP_VERSION__) setShowChangelog(true);
    } catch {
      void 0;
    }
  }, []);

  const dismissChangelog = () => {
    setShowChangelog(false);
    try {
      window.localStorage.setItem('vesten.lastSeenAppVersion', __APP_VERSION__);
    } catch {
      void 0;
    }
  };

  if (!online) {
    return (
      <div className="banner banner-offline" role="status">
        <Icon name="wifi-off" size={16} />
        <span>You&apos;re offline. Messages you write will queue and send when you reconnect.</span>
      </div>
    );
  }

  if (updateReady && !dismissedUpdate) {
    return (
      <div className="banner banner-update" role="status">
        <Icon name="refresh" size={16} />
        <span>A new version of Vesten is ready.</span>
        <button type="button" className="banner-action" onClick={applyUpdate}>
          Refresh now
        </button>
        <button
          type="button"
          className="banner-close"
          onClick={() => setDismissedUpdate(true)}
          aria-label="Dismiss update notice"
        >
          <Icon name="x" size={15} />
        </button>
      </div>
    );
  }

  if (showChangelog && latest?.notes) {
    const lines = changelogLines(latest.notes);
    return (
      <div className="banner banner-changelog" role="status">
        <Icon name="refresh" size={16} />
        <span>
          You&apos;re on Vesten v{__APP_VERSION__}. What&apos;s new:
          {lines.length > 0 ? (
            <ul className="banner-changelog-list">
              {lines.map((line, index) => (
                <li key={index}>{line}</li>
              ))}
            </ul>
          ) : null}
        </span>
        <button type="button" className="banner-action" onClick={dismissChangelog}>
          Got it
        </button>
      </div>
    );
  }

  if (newerVersion && latest && dismissedRelease !== newerVersion) {
    return (
      <div className="banner banner-release" role="status">
        <Icon name="download" size={16} />
        <span>
          Vesten v{latest.version} is available. You&apos;re on v{__APP_VERSION__}.
          {latest.notes ? (
            <details className="banner-changelog-details">
              <summary>What&apos;s new</summary>
              <ul className="banner-changelog-list">
                {changelogLines(latest.notes).map((line, index) => (
                  <li key={index}>{line}</li>
                ))}
              </ul>
            </details>
          ) : null}
        </span>
        <a className="banner-action" href={bestDownloadUrl(latest)} target="_blank" rel="noreferrer">
          Get update
        </a>
        <button
          type="button"
          className="banner-close"
          onClick={() => setDismissedRelease(latest.version)}
          aria-label="Dismiss release notice"
        >
          <Icon name="x" size={15} />
        </button>
      </div>
    );
  }

  if (installAvailable && !dismissedInstall) {
    return (
      <div className="banner banner-install" role="status">
        <Icon name="download" size={16} />
        <span>Keep Vesten close: install it as an app on this device.</span>
        <button
          type="button"
          className="banner-action"
          onClick={() => {
            void promptInstall().then((outcome) => {
              if (outcome !== 'unavailable') setDismissedInstall(true);
            });
          }}
        >
          Install app
        </button>
        <button
          type="button"
          className="banner-close"
          onClick={() => setDismissedInstall(true)}
          aria-label="Dismiss install notice"
        >
          <Icon name="x" size={15} />
        </button>
      </div>
    );
  }

  return null;
}
