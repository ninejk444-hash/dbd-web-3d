import type { TouchControlsMode } from './SettingsManager';

export type HapticKind = 'tap' | 'light' | 'medium' | 'heavy' | 'success' | 'heartbeat';

export interface CloudServerPreset {
  id: string;
  labelTh: string;
  url: string;
}

export const CLOUD_SERVER_PRESETS: ReadonlyArray<CloudServerPreset> = [
  {
    id: 'singapore',
    labelTh: '🇸🇬 Singapore (ปิงต่ำ)',
    url: 'wss://dbd-web-3d-1.onrender.com/ws',
  },
  {
    id: 'primary',
    labelTh: '🌐 Render หลัก',
    url: 'wss://dbd-web-3d.onrender.com/ws',
  },
];

export const DEFAULT_NATIVE_SERVER_URL = 'wss://dbd-web-3d-1.onrender.com/ws';

interface CapacitorLike {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
  Plugins?: {
    App?: {
      addListener?: (
        event: string,
        cb: (data: { canGoBack?: boolean }) => void,
      ) => Promise<{ remove: () => void }> | { remove: () => void };
      exitApp?: () => void;
    };
  };
}

function getCapacitor(): CapacitorLike | undefined {
  if (typeof window === 'undefined') return undefined;
  return (window as unknown as { Capacitor?: CapacitorLike }).Capacitor;
}

export function isNativeMobileApp(): boolean {
  try {
    return Boolean(getCapacitor()?.isNativePlatform?.());
  } catch {
    return false;
  }
}

export function isNativeAndroidApp(): boolean {
  try {
    const cap = getCapacitor();
    return Boolean(cap?.isNativePlatform?.() && cap?.getPlatform?.() === 'android');
  } catch {
    return false;
  }
}

export function isTouchCapableDevice(): boolean {
  if (typeof window === 'undefined') return false;
  if (isNativeMobileApp()) return true;
  const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const maxPts = typeof navigator !== 'undefined' ? navigator.maxTouchPoints || 0 : 0;
  return coarse || maxPts > 0 || 'ontouchstart' in window;
}

export function shouldShowTouchHud(mode: TouchControlsMode): boolean {
  if (mode === 'on') return true;
  if (mode === 'off') return false;
  return isTouchCapableDevice();
}

/**
 * Determines whether the full Mobile-First AAA UI shell (landscape mobile lobby,
 * edge-to-edge modal sheets, centered pause card) should be active.
 */
export function isMobileLayoutViewport(mode: TouchControlsMode = 'auto'): boolean {
  if (typeof window === 'undefined') return false;
  if (isNativeMobileApp()) return true;
  if (mode === 'on') return true;
  const compactLandscape = window.innerHeight <= 540 && window.innerWidth <= 1080;
  const compactPortrait = window.innerWidth <= 720;
  return compactLandscape || compactPortrait || (isTouchCapableDevice() && window.innerWidth <= 1180);
}

export function syncMobileUiBodyClass(mode: TouchControlsMode = 'auto'): boolean {
  const active = isMobileLayoutViewport(mode);
  if (typeof document !== 'undefined') {
    document.body.classList.toggle('is-mobile-ui', active);
    document.body.classList.toggle('is-native-app', isNativeMobileApp());
  }
  return active;
}

let hapticsEnabled = true;

export function setHapticsEnabled(enabled: boolean): void {
  hapticsEnabled = enabled;
}

export function triggerHaptic(kind: HapticKind): void {
  if (!hapticsEnabled) return;
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
  try {
    switch (kind) {
      case 'tap':
        navigator.vibrate(10);
        break;
      case 'light':
        navigator.vibrate(18);
        break;
      case 'medium':
        navigator.vibrate(34);
        break;
      case 'heavy':
        navigator.vibrate([38, 24, 64]);
        break;
      case 'success':
        navigator.vibrate([16, 20, 30]);
        break;
      case 'heartbeat':
        navigator.vibrate([12, 46, 20]);
        break;
    }
  } catch {
    // Ignore vibration errors on unsupported browsers
  }
}

/**
 * Attempts fullscreen + landscape orientation lock on mobile web browsers.
 * Native Android APK enforces sensorLandscape + Sticky Immersive Fullscreen directly in MainActivity.java.
 */
export function requestMobileLandscapeFullscreen(): void {
  if (typeof document === 'undefined' || isNativeMobileApp() || !isTouchCapableDevice()) return;
  try {
    const el = document.documentElement;
    if (!document.fullscreenElement && typeof el.requestFullscreen === 'function') {
      void el.requestFullscreen().catch(() => {});
    }
    const orient = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
    if (orient && typeof orient.lock === 'function') {
      void orient.lock('landscape').catch(() => {});
    }
  } catch {
    // Ignore when blocked by browser gesture policy
  }
}

/**
 * Wires Android hardware back button / gesture to in-game modal/pause navigation cleanly.
 */
export function registerNativeBackHandler(onBack: () => boolean): () => void {
  let disposed = false;
  let pluginHandle: { remove: () => void } | null = null;

  const capApp = getCapacitor()?.Plugins?.App;
  if (capApp?.addListener) {
    try {
      const res = capApp.addListener('backButton', () => {
        if (disposed) return;
        const handled = onBack();
        if (!handled) {
          capApp.exitApp?.();
        }
      });
      if (res && typeof (res as Promise<{ remove: () => void }>).then === 'function') {
        void (res as Promise<{ remove: () => void }>).then((h) => {
          if (disposed) h.remove();
          else pluginHandle = h;
        });
      } else if (res && typeof (res as { remove: () => void }).remove === 'function') {
        pluginHandle = res as { remove: () => void };
      }
    } catch {
      // Ignore if App plugin is unavailable
    }
  }

  return () => {
    disposed = true;
    pluginHandle?.remove();
    pluginHandle = null;
  };
}
