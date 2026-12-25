import { useState } from 'react';
import { Icon } from './GimpArt';
import { downloadEncryptedMedia, useDecryptedMedia } from '../hooks/useMedia';
import { formatBytes, formatDuration } from '../lib/format';
import type { MediaMeta, MomentAttachment } from '../types';

type ChatMediaProps = {
  media: MediaMeta;
  keyB64: string;
  onOpenImage?: (url: string, name: string) => void;
};

export function ChatMediaView({ media, keyB64, onOpenImage }: ChatMediaProps) {
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const shouldDecrypt = media.kind === 'image' || media.kind === 'video' || media.kind === 'voice';
  const { url, loading, error } = useDecryptedMedia(shouldDecrypt ? media.id : null, keyB64, media.mime);

  if (media.kind === 'image') {
    if (loading) {
      return (
        <div className="media-placeholder">
          <Icon name="loader" className="spin" size={20} /> Decrypting photo…
        </div>
      );
    }
    if (error || !url) return <div className="media-placeholder media-error">Photo unavailable.</div>;
    return (
      <button
        type="button"
        className="chat-image-btn"
        onClick={() => onOpenImage?.(url, media.name)}
        aria-label={`Open photo ${media.name}`}
      >
        <img src={url} alt={media.name || 'Shared photo'} className="chat-image" loading="lazy" />
      </button>
    );
  }

  if (media.kind === 'video') {
    if (loading) {
      return (
        <div className="media-placeholder">
          <Icon name="loader" className="spin" size={20} /> Decrypting video…
        </div>
      );
    }
    if (error || !url) return <div className="media-placeholder media-error">Video unavailable.</div>;
    return <video src={url} controls preload="metadata" className="chat-video" aria-label={media.name || 'Shared video'} />;
  }

  if (media.kind === 'voice') {
    if (loading) {
      return (
        <div className="media-placeholder">
          <Icon name="loader" className="spin" size={20} /> Decrypting voice note…
        </div>
      );
    }
    if (error || !url) return <div className="media-placeholder media-error">Voice note unavailable.</div>;
    return (
      <div className="voice-note">
        <span className="voice-icon" aria-hidden="true">
          <Icon name="volume" size={18} />
        </span>
        <div className="voice-main">
          <audio src={url} controls preload="metadata" aria-label="Voice note" />
          <span className="voice-meta">
            <Icon name="play" size={12} /> Voice note · {formatDuration(media.duration || 0)}
          </span>
        </div>
      </div>
    );
  }

  const handleDownload = async () => {
    setDownloading(true);
    setDownloadError(null);
    try {
      await downloadEncryptedMedia(media.id, keyB64, media.mime, media.name || 'file');
    } catch {
      setDownloadError('Could not decrypt this file.');
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="file-card">
      <span className="file-icon" aria-hidden="true">
        <Icon name="file-text" size={20} />
      </span>
      <div className="file-meta">
        <span className="file-name">{media.name || 'File'}</span>
        <span className="file-size">{formatBytes(media.size)}</span>
        {downloadError ? <span className="form-error">{downloadError}</span> : null}
      </div>
      <button type="button" className="icon-btn" onClick={handleDownload} disabled={downloading} aria-label={`Download ${media.name}`}>
        <Icon name={downloading ? 'loader' : 'download'} size={18} className={downloading ? 'spin' : ''} />
      </button>
    </div>
  );
}

type MomentMediaProps = {
  attachment: MomentAttachment;
  keyB64: string;
};

export function MomentMediaView({ attachment, keyB64 }: MomentMediaProps) {
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const shouldDecrypt = attachment.kind === 'image' || attachment.kind === 'video';
  const { url, loading, error } = useDecryptedMedia(shouldDecrypt ? attachment.id : null, keyB64, attachment.mime);

  if (attachment.kind === 'image') {
    if (loading) {
      return (
        <div className="media-placeholder moment-media-placeholder">
          <Icon name="loader" className="spin" size={20} /> Decrypting photo…
        </div>
      );
    }
    if (error || !url) return <div className="media-placeholder media-error moment-media-placeholder">Photo unavailable.</div>;
    return <img src={url} alt={attachment.name || 'Photo'} className="moment-image" loading="lazy" />;
  }

  if (attachment.kind === 'video') {
    if (loading) {
      return (
        <div className="media-placeholder moment-media-placeholder">
          <Icon name="loader" className="spin" size={20} /> Decrypting video…
        </div>
      );
    }
    if (error || !url) return <div className="media-placeholder media-error moment-media-placeholder">Video unavailable.</div>;
    return <video src={url} controls preload="metadata" className="moment-video" aria-label={attachment.name || 'Video'} />;
  }

  const handleDownload = async () => {
    setDownloading(true);
    setDownloadError(null);
    try {
      await downloadEncryptedMedia(attachment.id, keyB64, attachment.mime, attachment.name || 'file');
    } catch {
      setDownloadError('Could not decrypt this file.');
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="file-card">
      <span className="file-icon" aria-hidden="true">
        <Icon name="file-text" size={20} />
      </span>
      <div className="file-meta">
        <span className="file-name">{attachment.name || 'File'}</span>
        <span className="file-size">{formatBytes(attachment.size)}</span>
        {downloadError ? <span className="form-error">{downloadError}</span> : null}
      </div>
      <button
        type="button"
        className="icon-btn"
        onClick={handleDownload}
        disabled={downloading}
        aria-label={`Download ${attachment.name}`}
      >
        <Icon name={downloading ? 'loader' : 'download'} size={18} className={downloading ? 'spin' : ''} />
      </button>
    </div>
  );
}
