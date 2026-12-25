import { useDecryptedMedia } from '../hooks/useMedia';
import { initialsFor } from '../lib/format';

const PALETTES = 7;

function paletteFor(seed: string): number {
  let hash = 0;
  for (let index = 0; index < seed.length; index += 1) {
    hash = (hash * 31 + seed.charCodeAt(index)) >>> 0;
  }
  return hash % PALETTES;
}

type AvatarProps = {
  name: string;
  seed?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  online?: boolean;
  kind?: 'user' | 'crew';
  mediaId?: string | null;
  keyB64?: string | null;
};

export function Avatar({ name, seed, size = 'md', online, kind = 'user', mediaId, keyB64 }: AvatarProps) {
  const key = (seed || name || 'hearth').toLowerCase();
  const palette = paletteFor(key);
  const initials = kind === 'crew' ? name.slice(0, 1).toUpperCase() : initialsFor(name);
  const { url } = useDecryptedMedia(
    kind === 'user' && mediaId && keyB64 ? mediaId : null,
    keyB64 || '',
    'image/jpeg',
  );

  return (
    <span
      className={`avatar avatar-${size} avatar-p${palette} ${kind === 'crew' ? 'avatar-crew' : ''} ${url ? 'has-photo' : ''}`}
      aria-hidden="true"
    >
      {url ? <img src={url} alt="" className="avatar-photo" /> : <span>{initials || '?'}</span>}
      {typeof online === 'boolean' ? <i className={`presence-dot ${online ? 'is-online' : ''}`} /> : null}
    </span>
  );
}
