import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { isNative } from '../lib/native';

type InstallOutcome = 'accepted' | 'dismissed' | 'unavailable';

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
};

type PwaContextValue = {
  installAvailable: boolean;
  promptInstall: () => Promise<InstallOutcome>;
  isStandalone: boolean;
  isIos: boolean;
  updateReady: boolean;
  applyUpdate: () => void;
  online: boolean;
};

const PwaContext = createContext<PwaContextValue | null>(null);

function detectStandalone(): boolean {
  if (isNative) return true;
  const media = window.matchMedia('(display-mode: standalone)').matches;
  const iosStandalone = Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
  return media || iosStandalone;
}

function detectIos(): boolean {
  const ua = navigator.userAgent || '';
  if (/iPhone|iPad|iPod/i.test(ua)) return true;
  return /Macintosh/.test(ua) && navigator.maxTouchPoints > 1;
}

export function PwaProvider({ children }: { children: ReactNode }) {
  const [installEvent, setInstallEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [isStandalone, setIsStandalone] = useState<boolean>(detectStandalone);
  const [updateReady, setUpdateReady] = useState(false);
  const [online, setOnline] = useState<boolean>(() => navigator.onLine);

  useEffect(() => {
    const onBeforeInstall = (event: Event) => {
      event.preventDefault();
      setInstallEvent(event as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setInstallEvent(null);
      setIsStandalone(true);
    };
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    if (!('serviceWorker' in navigator) || import.meta.env.DEV || isNative) return;
    let disposed = false;
    let updateTimer = 0;
    let hadController = Boolean(navigator.serviceWorker.controller);
    const onControllerChange = () => {
      if (!hadController) {
        hadController = true;
        return;
      }
      setUpdateReady(true);
      void navigator.serviceWorker.getRegistration().then((registration) => {
        if (registration?.waiting) registration.waiting.postMessage({ type: 'SKIP_WAITING' });
      });
    };
    navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);
    const register = async () => {
      try {
        const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
        if (disposed) return;
        if (registration.active && !navigator.serviceWorker.controller) hadController = true;
        updateTimer = window.setInterval(() => {
          registration.update().catch(() => undefined);
        }, 30 * 60_000);
      } catch {
        void 0;
      }
    };
    void register();
    return () => {
      disposed = true;
      if (updateTimer) window.clearInterval(updateTimer);
      navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
    };
  }, []);

  useEffect(() => {
    const query = window.matchMedia('(display-mode: standalone)');
    const onChange = () => setIsStandalone(detectStandalone());
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);

  const promptInstall = useCallback(async (): Promise<InstallOutcome> => {
    if (!installEvent) return 'unavailable';
    try {
      await installEvent.prompt();
      const choice = await installEvent.userChoice;
      setInstallEvent(null);
      return choice.outcome;
    } catch {
      return 'unavailable';
    }
  }, [installEvent]);

  const applyUpdate = useCallback(() => {
    window.location.reload();
  }, []);

  const value = useMemo<PwaContextValue>(
    () => ({
      installAvailable: Boolean(installEvent) && !isStandalone,
      promptInstall,
      isStandalone,
      isIos: detectIos(),
      updateReady,
      applyUpdate,
      online,
    }),
    [installEvent, isStandalone, promptInstall, updateReady, applyUpdate, online],
  );

  return <PwaContext.Provider value={value}>{children}</PwaContext.Provider>;
}

export function usePwa(): PwaContextValue {
  const value = useContext(PwaContext);
  if (!value) throw new Error('usePwa must be used inside PwaProvider');
  return value;
}
