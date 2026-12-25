import { useEffect, useState, type CSSProperties } from 'react';

export type IconName =
  | 'archive'
  | 'arrow-left'
  | 'arrow-right'
  | 'ban'
  | 'bell'
  | 'bell-ring'
  | 'calendar'
  | 'calendar-plus'
  | 'camera'
  | 'check'
  | 'check-check'
  | 'chevron-down'
  | 'chevron-right'
  | 'clock'
  | 'compass'
  | 'copy'
  | 'download'
  | 'eye'
  | 'eye-off'
  | 'file-down'
  | 'file-text'
  | 'fingerprint'
  | 'flame'
  | 'globe'
  | 'heart'
  | 'heart-filled'
  | 'heart-handshake'
  | 'history'
  | 'house'
  | 'image-plus'
  | 'info'
  | 'key'
  | 'laptop'
  | 'link'
  | 'loader'
  | 'lock'
  | 'log-out'
  | 'mail'
  | 'mail-check'
  | 'map-pin'
  | 'message-circle'
  | 'message-heart'
  | 'mic'
  | 'monitor'
  | 'moon'
  | 'more-horiz'
  | 'paperclip'
  | 'pause'
  | 'pencil'
  | 'play'
  | 'plus'
  | 'refresh'
  | 'reply'
  | 'save'
  | 'search'
  | 'send'
  | 'shield-alert'
  | 'shield-check'
  | 'smartphone'
  | 'smile-plus'
  | 'square-pen'
  | 'star'
  | 'star-filled'
  | 'sun'
  | 'trash'
  | 'triangle-alert'
  | 'upload'
  | 'user-check'
  | 'user-minus'
  | 'user-plus'
  | 'user-round'
  | 'user-round-plus'
  | 'user-x'
  | 'users'
  | 'users-round'
  | 'volume'
  | 'wifi-off'
  | 'x';

type IconProps = {
  name: IconName;
  size?: number;
  className?: string;
  label?: string;
};

export function Icon({ name, size = 18, className = '', label }: IconProps) {
  const url = `url("/icons/ui/${name}.png")`;
  const style: CSSProperties = {
    width: size,
    height: size,
    WebkitMaskImage: url,
    maskImage: url,
  };
  return (
    <span
      className={`gimp-icon ${className}`.trim()}
      style={style}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    />
  );
}

function usePrefersReducedMotion(): boolean {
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

export function HearthMark({
  size = 34,
  className = '',
}: {
  size?: number;
  animated?: boolean;
  className?: string;
}) {
  return (
    <img
      src="/art/vesten-frost-mark.png"
      alt=""
      aria-hidden="true"
      width={size}
      height={size}
      className={`hearth-mark-img ${className}`.trim()}
      draggable={false}
    />
  );
}

export function AnimatedHearth() {
  const reduced = usePrefersReducedMotion();
  const [paused, setPaused] = useState(false);
  const [frame, setFrame] = useState(0);
  const playing = !reduced && !paused;

  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => {
      setFrame((current) => (current + 1) % 6);
    }, 170);
    return () => window.clearInterval(timer);
  }, [playing]);

  return (
    <figure className="hearth-scene-figure">
      <div className="hearth-scene-stage">
        {[0, 1, 2, 3, 4, 5].map((index) => (
          <img
            key={index}
            src={`/art/hearth-scene-${index}.png`}
            alt={index === 0 ? 'Hand-painted cozy stone hearth fireplace with warm dancing flames, tea mug, and trailing ivy' : ''}
            aria-hidden={index === 0 ? undefined : true}
            className={`hearth-scene-frame ${frame === index ? 'is-visible' : ''}`}
            width={640}
            height={520}
            draggable={false}
          />
        ))}
      </div>
      {!reduced ? (
        <button
          type="button"
          className="scene-toggle-btn"
          onClick={() => setPaused((value) => !value)}
          aria-label={paused ? 'Play fireplace animation' : 'Pause fireplace animation'}
        >
          <Icon name={paused ? 'play' : 'pause'} size={13} />
          <span>{paused ? 'Play hearth' : 'Pause hearth'}</span>
        </button>
      ) : null}
    </figure>
  );
}

export type SpotName = 'empty-moments' | 'empty-chats' | 'empty-plans' | 'empty-friends' | 'recovery-kit';

export function SpotArt({ name, alt = '', width = 280 }: { name: SpotName; alt?: string; width?: number }) {
  return (
    <div className="spot-art-wrap" aria-hidden={alt ? undefined : true}>
      <img
        src={`/art/${name}.png`}
        alt={alt}
        width={width}
        className="spot-art-img"
        loading="lazy"
        draggable={false}
      />
    </div>
  );
}

export function InkDivider({ className = '' }: { className?: string }) {
  return <div className={`ink-divider ${className}`.trim()} aria-hidden="true" />;
}
