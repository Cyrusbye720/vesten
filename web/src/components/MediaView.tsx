import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from './GimpArt';
import { downloadEncryptedMedia, useDecryptedMedia } from '../hooks/useMedia';
import { formatBytes, formatDuration } from '../lib/format';
import type { MediaMeta, MomentAttachment } from '../types';

type ChatMediaProps = {
  media: MediaMeta;
  keyB64: string;
  onOpenImage?: (url: string, name: string, kind?: 'image' | 'video') => void;
};

function seedBars(seed: string, count: number): number[] {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const bars: number[] = [];
  for (let i = 0; i < count; i += 1) {
    h ^= h << 13;
    h ^= h >>> 17;
    h ^= h << 5;
    const raw = (Math.abs(h) % 100) / 100;
    bars.push(0.22 + raw * 0.78);
  }
  return bars;
}

function VoiceNotePlayer({ url, media }: { url: string; media: MediaMeta }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(media.duration || 0);
  const [rate, setRate] = useState(1);
  const [peaks, setPeaks] = useState<number[]>(() => seedBars(media.id, 30));

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;
        const response = await fetch(url);
        const bytes = await response.arrayBuffer();
        const ctx = new AudioCtx();
        const decoded = await ctx.decodeAudioData(bytes);
        await ctx.close().catch(() => undefined);
        if (cancelled) return;
        const data = decoded.getChannelData(0);
        const count = 30;
        const block = Math.max(1, Math.floor(data.length / count));
        const next: number[] = [];
        let max = 0.01;
        for (let i = 0; i < count; i += 1) {
          let sum = 0;
          const start = i * block;
          for (let j = 0; j < block && start + j < data.length; j += 1) {
            sum += Math.abs(data[start + j]);
          }
          const avg = sum / block;
          next.push(avg);
          if (avg > max) max = avg;
        }
        setPeaks(next.map((v) => Math.max(0.16, Math.min(1, v / max))));
        if (Number.isFinite(decoded.duration) && decoded.duration > 0) {
          setDuration(decoded.duration);
        }
      } catch {
        void 0;
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [url, media.id]);

  const progress = duration > 0 ? Math.max(0, Math.min(1, current / duration)) : 0;

  const togglePlay = () => {
    const el = audioRef.current;
    if (!el) return;
    if (el.paused) {
      el.playbackRate = rate;
      void el.play();
    } else {
      el.pause();
    }
  };

  const seekTo = (ratio: number) => {
    const el = audioRef.current;
    if (!el || !duration) return;
    const clamped = Math.max(0, Math.min(1, ratio));
    el.currentTime = clamped * duration;
    setCurrent(el.currentTime);
  };

  const cycleRate = () => {
    const next = rate === 1 ? 1.5 : rate === 1.5 ? 2 : 1;
    setRate(next);
    if (audioRef.current) audioRef.current.playbackRate = next;
  };

  return (
    <div className="voice-note voice-waveform-card">
      <audio
        ref={audioRef}
        src={url}
        preload="metadata"
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setDuration(d);
        }}
        onTimeUpdate={(e) => setCurrent(e.currentTarget.currentTime)}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          setCurrent(0);
        }}
      />
      <button
        type="button"
        className="voice-play-btn"
        onClick={togglePlay}
        aria-label={playing ? 'Pause voice note' : 'Play voice note'}
      >
        <Icon name={playing ? 'pause' : 'play'} size={15} />
      </button>
      <div className="voice-main">
        <div
          className="voice-bars"
          role="slider"
          aria-label="Voice note progress"
          aria-valuemin={0}
          aria-valuemax={Math.round(duration || 1)}
          aria-valuenow={Math.round(current)}
          tabIndex={0}
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            seekTo((e.clientX - rect.left) / Math.max(1, rect.width));
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight') seekTo(progress + 0.08);
            if (e.key === 'ArrowLeft') seekTo(progress - 0.08);
          }}
        >
          {peaks.map((height, idx) => {
            const filled = (idx + 1) / peaks.length <= progress;
            return (
              <span
                key={idx}
                className={`voice-bar ${filled ? 'is-filled' : ''}`}
                style={{ height: `${Math.round(height * 100)}%` }}
              />
            );
          })}
        </div>
        <div className="voice-meta-row">
          <span className="voice-meta">
            {formatDuration(playing || current > 0 ? current : duration)}
          </span>
          <button type="button" className="voice-rate-btn" onClick={cycleRate} aria-label="Change playback speed">
            {rate}x
          </button>
        </div>
      </div>
    </div>
  );
}

export function ChatMediaView({ media, keyB64, onOpenImage }: ChatMediaProps) {
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const shouldDecrypt =
    media.kind === 'image' || media.kind === 'video' || media.kind === 'voice' || media.kind === 'sticker';
  const { url, loading, error } = useDecryptedMedia(shouldDecrypt ? media.id : null, keyB64, media.mime);

  const labelFallback = useMemo(() => media.name || 'Shared media', [media.name]);

  if (media.kind === 'sticker') {
    if (loading) return <div className="media-placeholder sticker-placeholder"><Icon name="loader" className="spin" size={16} /></div>;
    if (error || !url) return <div className="media-placeholder media-error">Sticker unavailable.</div>;
    return <img src={url} alt={labelFallback} className="chat-sticker" loading="lazy" />;
  }

  if (media.kind === 'image') {
    if (loading) {
      return (
        <div className="media-placeholder">
          <Icon name="loader" className="spin" size={20} /> Decrypting photo...
        </div>
      );
    }
    if (error || !url) return <div className="media-placeholder media-error">Photo unavailable.</div>;
    return (
      <button
        type="button"
        className="chat-image-btn"
        onClick={() => onOpenImage?.(url, media.name, 'image')}
        aria-label={`Open photo ${media.name}`}
      >
        <img
          src={url}
          alt={media.name || 'Shared photo'}
          className="chat-image is-buffering-media"
          loading="lazy"
          onLoad={(event) => event.currentTarget.classList.add('is-loaded-media')}
        />
      </button>
    );
  }

  if (media.kind === 'video') {
    if (loading) {
      return (
        <div className="media-placeholder">
          <Icon name="loader" className="spin" size={20} /> Decrypting video...
        </div>
      );
    }
    if (error || !url) return <div className="media-placeholder media-error">Video unavailable.</div>;
    return (
      <div className="chat-video-wrap">
        <video
          src={url}
          controls
          preload="metadata"
          playsInline
          className="chat-video is-buffering-media"
          aria-label={labelFallback}
          onLoadedData={(event) => event.currentTarget.classList.add('is-loaded-media')}
        />
        <button
          type="button"
          className="video-expand-btn"
          onClick={() => onOpenImage?.(url, media.name || 'Video', 'video')}
          aria-label="Open video fullscreen"
        >
          <Icon name="play" size={13} /> Fullscreen
        </button>
      </div>
    );
  }

  if (media.kind === 'voice') {
    if (loading) {
      return (
        <div className="media-placeholder">
          <Icon name="loader" className="spin" size={20} /> Decrypting voice note...
        </div>
      );
    }
    if (error || !url) return <div className="media-placeholder media-error">Voice note unavailable.</div>;
    return <VoiceNotePlayer url={url} media={media} />;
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
  onOpen?: (url: string, name: string, kind: 'image' | 'video') => void;
};

export function MomentMediaView({ attachment, keyB64, onOpen }: MomentMediaProps) {
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const shouldDecrypt = attachment.kind === 'image' || attachment.kind === 'video';
  const { url, loading, error } = useDecryptedMedia(shouldDecrypt ? attachment.id : null, keyB64, attachment.mime);

  if (attachment.kind === 'image') {
    if (loading) {
      return (
        <div className="media-placeholder moment-media-placeholder">
          <Icon name="loader" className="spin" size={20} /> Decrypting photo...
        </div>
      );
    }
    if (error || !url) return <div className="media-placeholder media-error moment-media-placeholder">Photo unavailable.</div>;
    return (
      <button
        type="button"
        className="chat-image-btn moment-media-btn"
        onClick={() => onOpen?.(url, attachment.name || 'Photo', 'image')}
        aria-label={`Open photo ${attachment.name || ''}`}
      >
        <img
          src={url}
          alt={attachment.name || 'Photo'}
          className="moment-image is-buffering-media"
          loading="lazy"
          onLoad={(event) => event.currentTarget.classList.add('is-loaded-media')}
        />
      </button>
    );
  }

  if (attachment.kind === 'video') {
    if (loading) {
      return (
        <div className="media-placeholder moment-media-placeholder">
          <Icon name="loader" className="spin" size={20} /> Decrypting video...
        </div>
      );
    }
    if (error || !url) return <div className="media-placeholder media-error moment-media-placeholder">Video unavailable.</div>;
    return (
      <div className="chat-video-wrap">
        <video
          src={url}
          controls
          preload="metadata"
          playsInline
          className="moment-video is-buffering-media"
          aria-label={attachment.name || 'Video'}
          onLoadedData={(event) => event.currentTarget.classList.add('is-loaded-media')}
        />
        {onOpen ? (
          <button type="button" className="video-expand-btn" onClick={() => onOpen(url, attachment.name || 'Video', 'video')}>
            <Icon name="play" size={13} /> Fullscreen
          </button>
        ) : null}
      </div>
    );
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
