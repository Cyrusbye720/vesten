import { useEffect, useState } from 'react';
import { useTheme } from '../context/ThemeContext';
import { Icon } from './GimpArt';

function isNightHour(date: Date = new Date()): boolean {
  const hour = date.getHours();
  return hour < 6 || hour >= 18;
}

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );
  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setReduced(query.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);
  return reduced;
}

export function AmbientScene({ variant }: { variant: 'auth' | 'shell' }) {
  const { ambientPaused, backdrop, resolvedTheme } = useTheme();
  const reduced = useReducedMotion();
  const [night, setNight] = useState<boolean>(() => isNightHour());

  useEffect(() => {
    const timer = window.setInterval(() => setNight(isNightHour()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const period = night ? 'night' : 'morning';
  const showScene = backdrop === 'scene';
  const staticOnly = reduced || ambientPaused;
  const sceneSrc = staticOnly ? `/art/hearth-bg-${period}-poster.webp` : `/art/hearth-bg-${period}.webp`;
  const grainSrc = resolvedTheme === 'dark' ? '/art/bg-graphite-grain.webp' : '/art/bg-chalk-grain.webp';

  return (
    <div
      className={`ambient-scene ambient-scene-${variant} is-${period} is-${resolvedTheme} backdrop-${backdrop}`}
      aria-hidden="true"
    >
      <img
        src={showScene ? sceneSrc : grainSrc}
        alt=""
        className={showScene ? 'ambient-scene-media' : 'ambient-scene-texture'}
        draggable={false}
        decoding="async"
      />
      <div className="ambient-scene-grain" />
      <div className="ambient-scene-veil" />
    </div>
  );
}

export function AmbientControls({ compact = false }: { compact?: boolean }) {
  const { resolvedTheme, toggleTheme } = useTheme();
  const isDark = resolvedTheme === 'dark';

  return (
    <div className="ambient-controls">
      <button
        type="button"
        className={compact ? 'icon-btn' : 'scene-icon-btn'}
        onClick={toggleTheme}
        aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
        title={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
      >
        <Icon name={isDark ? 'sun' : 'moon'} size={compact ? 17 : 15} />
      </button>
    </div>
  );
}
