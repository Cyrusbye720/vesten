import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

export type ThemeTokens = {
  id: string;
  name: string;
  isDark: boolean;
  bg: string;
  surface: string;
  elevated: string;
  border: string;
  ink: string;
  inkMuted: string;
  accent: string;
};

export type BuiltinThemeId = 'system' | 'graphite' | 'chalk' | 'pine' | 'dusk';
export type ThemePreference = BuiltinThemeId | string;
export type BackdropMode = 'scene' | 'grain';

export const PRESET_THEMES: Record<Exclude<BuiltinThemeId, 'system'>, ThemeTokens> = {
  graphite: {
    id: 'graphite',
    name: 'Graphite',
    isDark: true,
    bg: '#0F1115',
    surface: '#161920',
    elevated: '#1E222B',
    border: '#282D38',
    ink: '#EEF0F4',
    inkMuted: '#9199A8',
    accent: '#5C7CFA',
  },
  chalk: {
    id: 'chalk',
    name: 'Chalk',
    isDark: false,
    bg: '#F5F4F0',
    surface: '#FFFFFF',
    elevated: '#ECEAE4',
    border: '#D8D4CA',
    ink: '#17191F',
    inkMuted: '#5C6370',
    accent: '#3B5BDB',
  },
  pine: {
    id: 'pine',
    name: 'Pine',
    isDark: true,
    bg: '#0E1412',
    surface: '#151E1B',
    elevated: '#1D2824',
    border: '#293832',
    ink: '#EDF2F0',
    inkMuted: '#8DA39B',
    accent: '#4FA88B',
  },
  dusk: {
    id: 'dusk',
    name: 'Dusk',
    isDark: true,
    bg: '#141118',
    surface: '#1D1823',
    elevated: '#26202E',
    border: '#342C3F',
    ink: '#F0EDF4',
    inkMuted: '#9D93AA',
    accent: '#C08497',
  },
};

export const PRESET_LIST: ThemeTokens[] = [
  PRESET_THEMES.graphite,
  PRESET_THEMES.chalk,
  PRESET_THEMES.pine,
  PRESET_THEMES.dusk,
];

const HEX_RE = /^#[0-9a-fA-F]{6}$/;
const STORAGE_KEY = 'vesten.theme.preference';
const LEGACY_STORAGE_KEY = 'hearth.theme';
const CUSTOM_KEY = 'vesten.theme.custom';
const BACKDROP_KEY = 'vesten.backdrop';
const MOTION_KEY = 'hearth.ambient.paused';

export function isValidHexColor(value: string): boolean {
  return HEX_RE.test(value.trim());
}

function normalizeTheme(raw: unknown): ThemeTokens | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim().slice(0, 64) : '';
  const name = typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim().slice(0, 40) : '';
  const isDark = typeof obj.isDark === 'boolean' ? obj.isDark : true;
  const bg = typeof obj.bg === 'string' ? obj.bg.trim() : '';
  const surface = typeof obj.surface === 'string' ? obj.surface.trim() : '';
  const elevated = typeof obj.elevated === 'string' ? obj.elevated.trim() : '';
  const border = typeof obj.border === 'string' ? obj.border.trim() : '';
  const ink = typeof obj.ink === 'string' ? obj.ink.trim() : '';
  const inkMuted = typeof obj.inkMuted === 'string' ? obj.inkMuted.trim() : '';
  const accent = typeof obj.accent === 'string' ? obj.accent.trim() : '';
  if (!id || !name) return null;
  if (![bg, surface, elevated, border, ink, inkMuted, accent].every(isValidHexColor)) return null;
  return { id, name, isDark, bg, surface, elevated, border, ink, inkMuted, accent };
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  return [
    Number.parseInt(clean.slice(0, 2), 16),
    Number.parseInt(clean.slice(2, 4), 16),
    Number.parseInt(clean.slice(4, 6), 16),
  ];
}

function rgba(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function readStoredCustomThemes(): ThemeTokens[] {
  try {
    const raw = window.localStorage.getItem(CUSTOM_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map(normalizeTheme).filter((item): item is ThemeTokens => Boolean(item));
  } catch {
    return [];
  }
}

function readStoredPreference(customThemes: ThemeTokens[]): ThemePreference {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY) || window.localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!stored) return 'system';
    if (stored === 'dark') return 'graphite';
    if (stored === 'light') return 'chalk';
    if (stored === 'system' || stored in PRESET_THEMES) return stored;
    if (customThemes.some((item) => item.id === stored)) return stored;
  } catch {
    void 0;
  }
  return 'system';
}

function readStoredBackdrop(): BackdropMode {
  try {
    const stored = window.localStorage.getItem(BACKDROP_KEY);
    if (stored === 'grain' || stored === 'scene') return stored;
  } catch {
    void 0;
  }
  return 'scene';
}

function readStoredMotion(): boolean {
  try {
    return window.localStorage.getItem(MOTION_KEY) === '1';
  } catch {
    return false;
  }
}

function isLocalNight(): boolean {
  const hour = new Date().getHours();
  return hour < 6 || hour >= 18;
}

export function resolveThemeTokens(preference: ThemePreference, customThemes: ThemeTokens[]): ThemeTokens {
  if (preference === 'system') {
    return isLocalNight() ? PRESET_THEMES.graphite : PRESET_THEMES.chalk;
  }
  if (preference in PRESET_THEMES) {
    return PRESET_THEMES[preference as Exclude<BuiltinThemeId, 'system'>];
  }
  const found = customThemes.find((item) => item.id === preference);
  return found || (isLocalNight() ? PRESET_THEMES.graphite : PRESET_THEMES.chalk);
}

function applyThemeTokens(tokens: ThemeTokens): void {
  const root = document.documentElement;
  const resolved = tokens.isDark ? 'dark' : 'light';
  root.setAttribute('data-theme', resolved);
  root.setAttribute('data-theme-id', tokens.id);
  root.style.setProperty('--paper-img', tokens.isDark ? "url('/art/paper-dark.png')" : "url('/art/paper-light.png')");
  root.style.setProperty('--bg', tokens.bg);
  root.style.setProperty('--bg-elevated', rgba(tokens.elevated, tokens.isDark ? 0.94 : 0.94));
  root.style.setProperty('--surface', tokens.surface);
  root.style.setProperty('--surface-2', tokens.elevated);
  root.style.setProperty('--surface-3', `color-mix(in srgb, ${tokens.elevated} 84%, ${tokens.ink})`);
  root.style.setProperty('--ink', tokens.ink);
  root.style.setProperty('--ink-soft', `color-mix(in srgb, ${tokens.ink} 82%, ${tokens.inkMuted})`);
  root.style.setProperty('--ink-muted', tokens.inkMuted);
  root.style.setProperty('--line', tokens.border);
  root.style.setProperty('--line-strong', `color-mix(in srgb, ${tokens.border} 78%, ${tokens.inkMuted})`);
  root.style.setProperty('--line-ink', `color-mix(in srgb, ${tokens.border} 60%, ${tokens.inkMuted})`);
  root.style.setProperty('--stamp', tokens.isDark ? 'rgba(0, 0, 0, 0.34)' : 'rgba(23, 25, 31, 0.08)');
  root.style.setProperty('--stamp-strong', tokens.isDark ? 'rgba(0, 0, 0, 0.5)' : 'rgba(23, 25, 31, 0.14)');
  root.style.setProperty('--ember', tokens.accent);
  root.style.setProperty('--ember-strong', `color-mix(in srgb, ${tokens.accent} 86%, ${tokens.isDark ? '#FFFFFF' : '#000000'})`);
  root.style.setProperty('--ember-soft', rgba(tokens.accent, tokens.isDark ? 0.16 : 0.12));
  root.style.setProperty('--gold', tokens.accent);
  root.style.setProperty('--gold-soft', rgba(tokens.accent, tokens.isDark ? 0.14 : 0.1));
  root.style.setProperty('--focus', tokens.accent);
  root.style.setProperty('--focus-ring', rgba(tokens.accent, tokens.isDark ? 0.28 : 0.22));
  root.style.setProperty('--overlay', tokens.isDark ? 'rgba(9, 11, 16, 0.72)' : 'rgba(23, 25, 31, 0.44)');
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', tokens.bg);
}

type ThemeContextValue = {
  preference: ThemePreference;
  resolvedTheme: 'light' | 'dark';
  activeTheme: ThemeTokens;
  customThemes: ThemeTokens[];
  backdrop: BackdropMode;
  setPreference: (preference: ThemePreference) => void;
  setBackdrop: (mode: BackdropMode) => void;
  toggleTheme: () => void;
  ambientPaused: boolean;
  toggleAmbient: () => void;
  saveCustomTheme: (theme: ThemeTokens) => void;
  deleteCustomTheme: (id: string) => void;
  duplicateTheme: (source: ThemeTokens) => ThemeTokens;
  importThemeJson: (jsonText: string) => ThemeTokens;
  exportThemeJson: (theme: ThemeTokens) => string;
};

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [customThemes, setCustomThemes] = useState<ThemeTokens[]>(() =>
    typeof window === 'undefined' ? [] : readStoredCustomThemes(),
  );
  const [preference, setPreferenceState] = useState<ThemePreference>(() =>
    typeof window === 'undefined' ? 'system' : readStoredPreference(readStoredCustomThemes()),
  );
  const [backdrop, setBackdropState] = useState<BackdropMode>(() =>
    typeof window === 'undefined' ? 'scene' : readStoredBackdrop(),
  );
  const [ambientPaused, setAmbientPaused] = useState<boolean>(() =>
    typeof window === 'undefined' ? false : readStoredMotion(),
  );
  const [clockTick, setClockTick] = useState(0);

  const activeTheme = useMemo(
    () => resolveThemeTokens(preference, customThemes),
    [preference, customThemes, clockTick],
  );
  const resolvedTheme: 'light' | 'dark' = activeTheme.isDark ? 'dark' : 'light';

  useEffect(() => {
    applyThemeTokens(activeTheme);
  }, [activeTheme]);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, preference);
    } catch {
      void 0;
    }
    if (preference !== 'system') return;
    const timer = window.setInterval(() => setClockTick((value) => value + 1), 60_000);
    return () => window.clearInterval(timer);
  }, [preference]);

  useEffect(() => {
    try {
      window.localStorage.setItem(CUSTOM_KEY, JSON.stringify(customThemes));
    } catch {
      void 0;
    }
  }, [customThemes]);

  useEffect(() => {
    try {
      window.localStorage.setItem(BACKDROP_KEY, backdrop);
    } catch {
      void 0;
    }
  }, [backdrop]);

  useEffect(() => {
    try {
      window.localStorage.setItem(MOTION_KEY, ambientPaused ? '1' : '0');
    } catch {
      void 0;
    }
  }, [ambientPaused]);

  const setPreference = useCallback((next: ThemePreference) => {
    setPreferenceState(next);
  }, []);

  const setBackdrop = useCallback((mode: BackdropMode) => {
    setBackdropState(mode);
  }, []);

  const toggleTheme = useCallback(() => {
    setPreferenceState((current) => {
      const active = resolveThemeTokens(current, customThemes);
      return active.isDark ? 'chalk' : 'graphite';
    });
  }, [customThemes]);

  const toggleAmbient = useCallback(() => {
    setAmbientPaused((value) => !value);
  }, []);

  const saveCustomTheme = useCallback((theme: ThemeTokens) => {
    const valid = normalizeTheme(theme);
    if (!valid) throw new Error('Theme fields must include a name and valid 6-digit hex colors.');
    setCustomThemes((current) => {
      const exists = current.some((item) => item.id === valid.id);
      if (exists) return current.map((item) => (item.id === valid.id ? valid : item));
      return [...current, valid];
    });
    setPreferenceState(valid.id);
  }, []);

  const deleteCustomTheme = useCallback((id: string) => {
    setCustomThemes((current) => current.filter((item) => item.id !== id));
    setPreferenceState((current) => (current === id ? 'system' : current));
  }, []);

  const duplicateTheme = useCallback((source: ThemeTokens): ThemeTokens => {
    const copy: ThemeTokens = {
      ...source,
      id: `custom-${Date.now()}`,
      name: `${source.name} Copy`.slice(0, 40),
    };
    setCustomThemes((current) => [...current, copy]);
    setPreferenceState(copy.id);
    return copy;
  }, []);

  const importThemeJson = useCallback((jsonText: string): ThemeTokens => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(jsonText);
    } catch {
      throw new Error('Paste valid theme JSON.');
    }
    const candidate = parsed && typeof parsed === 'object' ? { ...(parsed as Record<string, unknown>) } : null;
    if (!candidate) throw new Error('Theme JSON must be an object.');
    if (typeof candidate.id !== 'string' || !candidate.id.trim() || candidate.id in PRESET_THEMES || candidate.id === 'system') {
      candidate.id = `custom-${Date.now()}`;
    }
    const valid = normalizeTheme(candidate);
    if (!valid) throw new Error('Missing theme name or valid 6-digit hex color fields.');
    setCustomThemes((current) => {
      const exists = current.some((item) => item.id === valid.id);
      if (exists) return current.map((item) => (item.id === valid.id ? valid : item));
      return [...current, valid];
    });
    setPreferenceState(valid.id);
    return valid;
  }, []);

  const exportThemeJson = useCallback((theme: ThemeTokens): string => {
    return JSON.stringify(
      {
        id: theme.id,
        name: theme.name,
        isDark: theme.isDark,
        bg: theme.bg,
        surface: theme.surface,
        elevated: theme.elevated,
        border: theme.border,
        ink: theme.ink,
        inkMuted: theme.inkMuted,
        accent: theme.accent,
      },
      null,
      2,
    );
  }, []);

  const value = useMemo<ThemeContextValue>(
    () => ({
      preference,
      resolvedTheme,
      activeTheme,
      customThemes,
      backdrop,
      setPreference,
      setBackdrop,
      toggleTheme,
      ambientPaused,
      toggleAmbient,
      saveCustomTheme,
      deleteCustomTheme,
      duplicateTheme,
      importThemeJson,
      exportThemeJson,
    }),
    [
      preference,
      resolvedTheme,
      activeTheme,
      customThemes,
      backdrop,
      setPreference,
      setBackdrop,
      toggleTheme,
      ambientPaused,
      toggleAmbient,
      saveCustomTheme,
      deleteCustomTheme,
      duplicateTheme,
      importThemeJson,
      exportThemeJson,
    ],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const value = useContext(ThemeContext);
  if (!value) throw new Error('useTheme must be used inside ThemeProvider');
  return value;
}
